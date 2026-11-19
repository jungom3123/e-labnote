"""T03 — FR-002 / AT-008, AT-009, AT-010."""
import pytest

from tests.conftest import actor_for, meta

pytestmark = pytest.mark.django_db


def svc():
    from apps.projects import services

    return services


def inp(**kw):
    from apps.projects.contracts import ProjectInput

    return ProjectInput(**{"code": "P001", "name": "합성 프로젝트", "folder_id": None, **kw})


def lc(status, version, reason="사유"):
    from apps.projects.contracts import LifecycleInput

    return LifecycleInput(target_status=status, expected_version=version, reason=reason)


@pytest.fixture
def admin(make_user):
    return make_user("admin", admin=True)


def test_common_project_is_seeded():
    from apps.projects.models import Project

    common = Project.objects.get(is_common=True)
    assert common.name == "공통 업무" and common.status == "ACTIVE"


def test_anyone_creates_project_and_code_is_unique(admin, make_user):
    from apps.core.errors import ValidationFailedError

    svc().create_project(actor_for(make_user()), inp(code="OTHER"), meta())  # A-54: 누구나 생성
    pid = svc().create_project(actor_for(admin), inp(), meta())
    with pytest.raises(ValidationFailedError):
        svc().create_project(actor_for(admin), inp(code=" p001 ", name="다른"), meta())
    detail = svc().get_project(actor_for(admin), pid)
    assert detail["code"] == "P001" and detail["status"] == "ACTIVE"


def test_creator_receives_no_role(make_user):
    from apps.authorization.models import PermissionGrant

    u = make_user()
    before = set(PermissionGrant.objects.filter(user=u).values_list("action", flat=True))
    svc().create_project(actor_for(u), inp(), meta())
    assert set(PermissionGrant.objects.filter(user=u).values_list("action", flat=True)) == before


def test_create_is_idempotent(admin):
    key = meta("same-key")
    assert svc().create_project(actor_for(admin), inp(), key) == svc().create_project(actor_for(admin), inp(), key)


def test_folder_move_keeps_ids_and_grants_nothing(admin, make_user):

    f1 = svc().create_folder(actor_for(admin), "분석", None, meta())
    f2 = svc().create_folder(actor_for(admin), "합성", None, meta())
    pid = svc().create_project(actor_for(admin), inp(folder_id=f1), meta())
    before = svc().get_project(actor_for(admin), pid)
    svc().update_project(actor_for(admin), pid, {"folder_id": str(f2)}, before["row_version"], meta())
    after = svc().get_project(actor_for(admin), pid)
    assert (after["id"], after["code"]) == (before["id"], before["code"])
    assert after["folder_id"] == str(f2)

    outsider = make_user()  # 프로젝트·폴더 목록은 로그인 사용자 모두에게 보인다(A-52)
    assert svc().get_project(actor_for(outsider), pid)["id"] == str(pid)
    assert str(f2) in {f["id"] for f in svc().list_folders(actor_for(outsider))}


def test_folder_cycle_rejected(admin):
    from apps.core.errors import ValidationFailedError

    a = svc().create_folder(actor_for(admin), "A", None, meta())
    b = svc().create_folder(actor_for(admin), "B", a, meta())
    with pytest.raises(ValidationFailedError):
        svc().update_folder(actor_for(admin), a, {"parent_id": str(b)}, meta())
    with pytest.raises(ValidationFailedError):
        svc().update_folder(actor_for(admin), a, {"parent_id": str(a)}, meta())


def test_folder_delete_moves_contents_to_parent(admin):
    from apps.projects.models import Folder, Project

    root = svc().create_folder(actor_for(admin), "상위", None, meta())
    child = svc().create_folder(actor_for(admin), "하위", root, meta())
    grandchild = svc().create_folder(actor_for(admin), "손자", child, meta())
    pid = svc().create_project(actor_for(admin), inp(folder_id=child), meta())
    svc().delete_folder(actor_for(admin), child, meta())
    assert Project.objects.get(id=pid).folder_id == root
    assert Folder.objects.get(id=grandchild).parent_id == root


def test_lifecycle_transitions_and_conflicts(admin, make_user):
    from apps.core.errors import DomainError, PermissionDeniedError

    pid = svc().create_project(actor_for(admin), inp(), meta())
    v = svc().get_project(actor_for(admin), pid)["row_version"]
    r = svc().change_project_state(actor_for(admin), pid, lc("ARCHIVED", v), meta())
    with pytest.raises(DomainError) as e:  # 이전 버전으로 다시 시도
        svc().change_project_state(actor_for(admin), pid, lc("ACTIVE", v), meta())
    assert e.value.code == "STATE_CONFLICT"
    r = svc().change_project_state(actor_for(admin), pid, lc("ACTIVE", r.version, "복원"), meta())
    assert svc().get_project(actor_for(admin), pid)["status"] == "ACTIVE"

    with pytest.raises(DomainError) as e:
        svc().change_project_state(actor_for(admin), pid, lc("ACTIVE", r.version), meta())
    assert e.value.code == "STATE_CONFLICT"
    with pytest.raises(DomainError) as e:
        svc().change_project_state(actor_for(admin), pid, lc("ARCHIVED", r.version, reason=" "), meta())
    assert e.value.code == "VALIDATION_FAILED"
    with pytest.raises(DomainError) as e:  # AT-141: 종료(CLOSED)는 더 없다
        svc().change_project_state(actor_for(admin), pid, lc("CLOSED", r.version), meta())
    assert e.value.code == "VALIDATION_FAILED" and "target_status" in e.value.fields
    with pytest.raises(PermissionDeniedError):
        svc().change_project_state(actor_for(make_user()), pid, lc("ARCHIVED", r.version), meta())


def test_lifecycle_is_audited_with_reason(admin):
    from apps.audit.models import AuditEvent

    pid = svc().create_project(actor_for(admin), inp(), meta())
    v = svc().get_project(actor_for(admin), pid)["row_version"]
    svc().change_project_state(actor_for(admin), pid, lc("ARCHIVED", v, "과제 보관"), meta())
    ev = AuditEvent.objects.get(action="project.lifecycle_changed", resource_id=pid)
    assert ev.reason == "과제 보관" and ev.before_ref == "ACTIVE" and ev.after_ref == "ARCHIVED"


def test_common_project_cannot_be_archived_or_deleted(admin):
    from apps.core.errors import DomainError
    from apps.projects.models import Project

    common = Project.objects.get(is_common=True)
    for call in (
        lambda: svc().change_project_state(actor_for(admin), common.id, lc("ARCHIVED", common.row_version), meta()),
        lambda: svc().delete_project(actor_for(admin), common.id, meta()),
    ):
        with pytest.raises(DomainError) as e:
            call()
        assert e.value.code == "STATE_CONFLICT"


def test_empty_project_delete_is_audited_and_clears_grants(admin):
    from apps.audit.models import AuditEvent
    from apps.authorization.models import PermissionGrant
    from apps.projects.models import Project

    pid = svc().create_project(actor_for(admin), inp(), meta())
    svc().delete_project(actor_for(admin), pid, meta(reason="잘못 생성"))
    assert not Project.objects.filter(id=pid).exists()
    assert not PermissionGrant.objects.filter(scope_type="PROJECT", scope_id=pid).exists()
    assert AuditEvent.objects.filter(action="project.deleted", resource_id=pid, reason="잘못 생성").exists()


def test_list_shows_all_projects_to_everyone(admin, make_user):
    svc().create_project(actor_for(admin), inp(), meta())
    svc().create_project(actor_for(admin), inp(code="P002"), meta())
    assert len(svc().list_projects(actor_for(make_user()))) == 3  # 공통 업무 포함
    assert len(svc().list_projects(actor_for(admin))) == 3


def test_update_is_creator_or_manager_and_state_change_is_manager_only(admin, make_user):
    from apps.core.errors import PermissionDeniedError

    creator, other = make_user(), make_user()
    pid = svc().create_project(actor_for(creator), inp(), meta())
    v = svc().get_project(actor_for(creator), pid)["row_version"]
    with pytest.raises(PermissionDeniedError):
        svc().update_project(actor_for(other), pid, {"name": "남"}, v, meta())
    r = svc().update_project(actor_for(creator), pid, {"name": "내 것"}, v, meta())
    r = svc().update_project(actor_for(admin), pid, {"name": "관리자"}, r.version, meta())
    with pytest.raises(PermissionDeniedError):
        svc().change_project_state(actor_for(creator), pid, lc("ARCHIVED", r.version), meta())
    svc().change_project_state(actor_for(admin), pid, lc("ARCHIVED", r.version), meta())
    with pytest.raises(PermissionDeniedError):
        svc().delete_project(actor_for(other), pid, meta())


def test_projects_api_roundtrip(api, admin):
    a = api()
    a.login("admin")
    res = a.post("/api/v1/projects", {"code": "P9", "name": "API 프로젝트"}, key="k1")
    assert res.status_code == 201
    pid = res.json()["data"]["id"]
    detail = a.get(f"/api/v1/projects/{pid}").json()["data"]
    res = a.post(
        f"/api/v1/projects/{pid}/lifecycle",
        {"target_status": "ARCHIVED", "expected_version": detail["row_version"], "reason": "완료"}, key="k2",
    )
    assert res.status_code == 200
    assert a.get(f"/api/v1/projects/{pid}").json()["data"]["status"] == "ARCHIVED"
    bad = a.post(f"/api/v1/projects/{pid}/lifecycle", {"target_status": "CLOSED", "expected_version": detail["row_version"] + 1, "reason": "x"}, key="k2b")
    assert bad.status_code == 422 and "target_status" in bad.json()["error"]["fields"]
    assert a.delete(f"/api/v1/projects/{pid}", key="k3").status_code == 204


def test_project_code_is_upper_letters_and_digits(admin):
    """A-127: 소문자는 대문자로 바꾸고, 영문 대문자·숫자 밖의 글자(한글·기호·공백)는 거부한다."""
    from apps.core.errors import ValidationFailedError

    pid = svc().create_project(actor_for(admin), inp(code="abc12", name="소문자"), meta())
    assert svc().get_project(actor_for(admin), pid)["code"] == "ABC12"
    for bad in ["P-1", "가나", "A B", "A_1"]:
        with pytest.raises(ValidationFailedError) as e:
            svc().create_project(actor_for(admin), inp(code=bad, name=bad), meta())
        assert e.value.fields == {"code": "프로젝트 코드는 영문 대문자와 숫자만 쓸 수 있습니다."}
