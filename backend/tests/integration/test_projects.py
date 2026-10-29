"""T03 — FR-002 / AT-008, AT-009, AT-010."""
import pytest

from tests.conftest import actor_for, meta

pytestmark = pytest.mark.django_db


def svc():
    from apps.projects import services

    return services


def inp(**kw):
    from apps.projects.contracts import ProjectInput

    return ProjectInput(**{"code": "P-001", "name": "합성 프로젝트", "folder_id": None, **kw})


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


def test_create_project_requires_grant_and_unique_code(admin, make_user):
    from apps.core.errors import PermissionDeniedError, ValidationFailedError

    with pytest.raises(PermissionDeniedError):
        svc().create_project(actor_for(make_user()), inp(), meta())
    pid = svc().create_project(actor_for(admin), inp(), meta())
    with pytest.raises(ValidationFailedError):
        svc().create_project(actor_for(admin), inp(code=" p-001 ", name="다른"), meta())
    detail = svc().get_project(actor_for(admin), pid)
    assert detail["code"] == "P-001" and detail["status"] == "ACTIVE"


def test_creator_receives_management_grants_but_not_author(admin):
    from apps.authorization.services import allowed_scope

    pid = svc().create_project(actor_for(admin), inp(), meta())
    for action in ("projects.manage", "projects.members.manage", "permissions.manage"):
        assert pid in allowed_scope(actor_for(admin), action).any_ids
    # Author는 Manager가 프로젝트마다 지정한다(A-47). 생성자에게 자동으로 주지 않는다.
    from apps.authorization.models import PermissionGrant

    held = PermissionGrant.objects.filter(user=admin, scope_type="PROJECT", scope_id=pid).values_list("action", flat=True)
    assert set(held) == {"projects.manage", "projects.members.manage", "permissions.manage"}


def test_create_is_idempotent(admin):
    key = meta("same-key")
    assert svc().create_project(actor_for(admin), inp(), key) == svc().create_project(actor_for(admin), inp(), key)


def test_folder_move_keeps_ids_and_grants_nothing(admin, make_user):
    from apps.core.errors import PermissionDeniedError, NotFoundError

    f1 = svc().create_folder(actor_for(admin), "분석", None, meta())
    f2 = svc().create_folder(actor_for(admin), "합성", None, meta())
    pid = svc().create_project(actor_for(admin), inp(folder_id=f1), meta())
    before = svc().get_project(actor_for(admin), pid)
    svc().update_project(actor_for(admin), pid, {"folder_id": str(f2)}, before["row_version"], meta())
    after = svc().get_project(actor_for(admin), pid)
    assert (after["id"], after["code"]) == (before["id"], before["code"])
    assert after["folder_id"] == str(f2)

    outsider = make_user()
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        svc().get_project(actor_for(outsider), pid)
    assert all(p["id"] != str(pid) for p in svc().list_projects(actor_for(outsider)))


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
    r = svc().change_project_state(actor_for(admin), pid, lc("CLOSED", v), meta())
    with pytest.raises(DomainError) as e:  # 이전 버전으로 다시 시도
        svc().change_project_state(actor_for(admin), pid, lc("ACTIVE", v), meta())
    assert e.value.code == "STATE_CONFLICT"
    r = svc().change_project_state(actor_for(admin), pid, lc("ARCHIVED", r.version), meta())
    r = svc().change_project_state(actor_for(admin), pid, lc("ACTIVE", r.version, "복원"), meta())
    assert svc().get_project(actor_for(admin), pid)["status"] == "ACTIVE"

    with pytest.raises(DomainError) as e:
        svc().change_project_state(actor_for(admin), pid, lc("ACTIVE", r.version), meta())
    assert e.value.code == "STATE_CONFLICT"
    with pytest.raises(DomainError) as e:
        svc().change_project_state(actor_for(admin), pid, lc("CLOSED", r.version, reason=" "), meta())
    assert e.value.code == "VALIDATION_FAILED"
    with pytest.raises(PermissionDeniedError):
        svc().change_project_state(actor_for(make_user()), pid, lc("CLOSED", r.version), meta())


def test_lifecycle_is_audited_with_reason(admin):
    from apps.audit.models import AuditEvent

    pid = svc().create_project(actor_for(admin), inp(), meta())
    v = svc().get_project(actor_for(admin), pid)["row_version"]
    svc().change_project_state(actor_for(admin), pid, lc("CLOSED", v, "과제 종료"), meta())
    ev = AuditEvent.objects.get(action="project.lifecycle_changed", resource_id=pid)
    assert ev.reason == "과제 종료" and ev.before_ref == "ACTIVE" and ev.after_ref == "CLOSED"


def test_common_project_cannot_be_closed_or_deleted(admin):
    from apps.core.errors import DomainError
    from apps.projects.models import Project

    from apps.authorization.models import PermissionGrant

    common = Project.objects.get(is_common=True)
    PermissionGrant.objects.create(user=admin, action="projects.manage", scope_type="PROJECT", scope_id=common.id)
    for call in (
        lambda: svc().change_project_state(actor_for(admin), common.id, lc("CLOSED", common.row_version), meta()),
        lambda: svc().delete_project(actor_for(admin), common.id, meta()),
    ):
        with pytest.raises(DomainError) as e:
            call()
        assert e.value.code == "STATE_CONFLICT"


def test_delete_removes_role_assignments(admin):
    from apps.audit.models import AuditEvent
    from apps.authorization.models import PermissionGrant, RoleAssignment
    from apps.projects.models import Project

    pid = svc().create_project(actor_for(admin), inp(), meta())
    RoleAssignment.objects.create(user=admin, role_id="AUTHOR", scope_id=pid)
    svc().delete_project(actor_for(admin), pid, meta(reason="잘못 생성"))
    assert not Project.objects.filter(id=pid).exists()
    assert not PermissionGrant.objects.filter(scope_type="PROJECT", scope_id=pid).exists()
    assert not RoleAssignment.objects.filter(scope_id=pid).exists()
    assert AuditEvent.objects.filter(action="project.deleted", resource_id=pid, reason="잘못 생성").exists()


def test_list_shows_only_projects_with_grants(admin, make_user):
    from apps.authorization.models import PermissionGrant

    pid = svc().create_project(actor_for(admin), inp(), meta())
    svc().create_project(actor_for(admin), inp(code="P-002"), meta())
    member = make_user()
    PermissionGrant.objects.create(user=member, action="notes.read", scope_type="PROJECT", scope_id=pid)
    assert [p["id"] for p in svc().list_projects(actor_for(member))] == [str(pid)]
    # 시스템 권한 관리자는 권한 지정을 위해 전체 목록(메타데이터)을 본다
    assert len(svc().list_projects(actor_for(admin))) == 3  # 공통 업무 포함


def test_members_replace_with_version(admin, make_user):
    from apps.core.errors import DomainError

    pid = svc().create_project(actor_for(admin), inp(), meta())
    a, b = make_user(), make_user()
    v = svc().get_project(actor_for(admin), pid)["row_version"]
    r = svc().replace_members(actor_for(admin), pid, [a.id, b.id], v, meta())
    r = svc().replace_members(actor_for(admin), pid, [b.id], r.version, meta())
    assert svc().list_members(actor_for(admin), pid) == [str(b.id)]
    with pytest.raises(DomainError) as e:
        svc().replace_members(actor_for(admin), pid, [a.id], v, meta())
    assert e.value.code == "STATE_CONFLICT"


def test_projects_api_roundtrip(api, admin):
    a = api()
    a.login("admin")
    res = a.post("/api/v1/projects", {"code": "P-9", "name": "API 프로젝트"}, key="k1")
    assert res.status_code == 201
    pid = res.json()["data"]["id"]
    detail = a.get(f"/api/v1/projects/{pid}").json()["data"]
    res = a.post(
        f"/api/v1/projects/{pid}/lifecycle",
        {"target_status": "CLOSED", "expected_version": detail["row_version"], "reason": "완료"}, key="k2",
    )
    assert res.status_code == 200
    assert a.get(f"/api/v1/projects/{pid}").json()["data"]["status"] == "CLOSED"
    assert a.delete(f"/api/v1/projects/{pid}", key="k3").status_code == 204
