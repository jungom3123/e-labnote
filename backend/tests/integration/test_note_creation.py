"""T07 — FR-005, FR-006, FR-007 / AT-012, AT-013, AT-015(서버), AT-016, AT-017, AT-051."""
import datetime as dt

import pytest

from tests.conftest import actor_for, grant_author, meta

pytestmark = pytest.mark.django_db


def notes():
    from apps.notes import services

    return services


def create(user, project, key=None, **kw):
    from apps.notes.contracts import DraftCreateInput

    return notes().create_note(actor_for(user), DraftCreateInput(project_id=project, **kw), meta(key))


def save(user, view, changes, key=None):
    return notes().save_draft(actor_for(user), view.note_id, changes, view.etag, meta(key))


@pytest.fixture
def admin(make_user):
    return make_user("admin", admin=True)


@pytest.fixture
def project(admin):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    p = create_project(actor_for(admin), ProjectInput("P-1", "합성"), meta())
    grant_author(admin, p)
    return p


@pytest.fixture
def project2(admin):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    p = create_project(actor_for(admin), ProjectInput("P-2", "분석"), meta())
    grant_author(admin, p)
    return p


def test_project_alone_creates_draft(admin, project):
    v = create(admin, project, work_date=dt.date(2026, 10, 18))
    d = notes().get_draft(actor_for(admin), v.note_id)
    assert d["display_number"] == "P-1-0001"
    assert d["title"] == "" and d["result_summary"] == ""
    assert d["primary_experiment_state"] == "UNSET" and d["primary_formulation_state"] == "UNSET"
    assert d["work_date"] == "2026-10-18" and d["workflow_state"] == "DRAFT"
    assert v.draft_version == 0 and v.etag == f'"draft-{v.note_id}-0"'


def test_same_creation_key_returns_same_note(admin, project):
    from apps.notes.models import Note

    a = create(admin, project, key="card-1")
    b = create(admin, project, key="card-1")
    c = create(admin, project, key="card-2")
    assert a.note_id == b.note_id != c.note_id
    assert Note.objects.count() == 2


def test_display_numbers_are_unique_per_project_and_stable(admin, project, project2):
    a, b = create(admin, project), create(admin, project)
    c = create(admin, project2)
    d = notes().get_draft
    assert [d(actor_for(admin), x.note_id)["display_number"] for x in (a, b, c)] == ["P-1-0001", "P-1-0002", "P-2-0001"]
    save(admin, a, {"title": "새 제목", "work_date": "2026-01-02"})
    assert d(actor_for(admin), a.note_id)["display_number"] == "P-1-0001"


def test_create_requires_grant_and_active_project(admin, project, make_user):
    from apps.core.errors import PermissionDeniedError, StateConflictError
    from apps.projects.contracts import LifecycleInput
    from apps.projects.services import change_project_state, get_project

    with pytest.raises(PermissionDeniedError):
        create(make_user(), project)
    a = actor_for(admin)
    change_project_state(a, project, LifecycleInput("CLOSED", get_project(a, project)["row_version"], "종료"), meta())
    with pytest.raises(StateConflictError):
        create(admin, project)


def test_template_body_is_copied_at_creation(admin, project):
    from apps.catalog.services import create_collection
    from apps.templates import services as tpl

    a = actor_for(admin)
    coll = create_collection(a, {"scope": "PERSONAL", "name": "양식"}, meta())
    t = tpl.create_template(a, {"collection_id": coll, "name": "합성"}, meta())
    tv = tpl.create_template_version(a, t, {"field_schema": [], "initial_body": {"blocks": [{"type": "paragraph", "text": "목적:"}]}}, meta())
    v = create(admin, project, template_version_id=tv.id)
    tpl.create_template_version(a, t, {"field_schema": [], "initial_body": {"blocks": []}}, meta())
    tpl.retire_template(a, t, meta())
    d = notes().get_draft(a, v.note_id)
    assert d["body_json"] == {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "목적:"}]}]}
    assert d["template_version_id"] == str(tv.id)


def test_same_experiment_in_many_notes_but_not_other_project(admin, project, project2):
    from apps.catalog.services import register_experiment
    from apps.core.errors import ValidationFailedError

    a = actor_for(admin)
    exp = register_experiment(a, {"project_id": project, "code": "0012", "title": "t"}, meta())
    other = register_experiment(a, {"project_id": project2, "code": "E", "title": "t"}, meta())
    linked = {"primary_experiment_state": "LINKED", "primary_experiment_id": str(exp)}
    for _ in range(2):
        v = create(admin, project)
        save(admin, v, linked)
        assert notes().get_draft(a, v.note_id)["primary_experiment"]["code"] == "0012"
    v = create(admin, project)
    with pytest.raises(ValidationFailedError):
        save(admin, v, {"primary_experiment_state": "LINKED", "primary_experiment_id": str(other)})


def test_number_state_rules(admin, project):
    from apps.core.errors import ValidationFailedError

    v = create(admin, project)
    for bad in (
        {"primary_experiment_state": "LINKED"},
        {"primary_experiment_state": "NONE", "experiment_none_reason": "BECAUSE"},
        {"primary_experiment_id": "00000000-0000-0000-0000-000000000000"},
        {"primary_formulation_state": "LINKED", "primary_formulation_version_id": None},
    ):
        with pytest.raises(ValidationFailedError):
            save(admin, v, bad)
    v2 = save(admin, v, {"primary_experiment_state": "NONE", "experiment_none_reason": "NON_EXPERIMENT"})
    d = notes().get_draft(actor_for(admin), v.note_id)
    assert (d["primary_experiment_state"], d["experiment_none_reason"]) == ("NONE", "NON_EXPERIMENT")
    save(admin, v2, {"primary_experiment_state": "UNSET"})
    d = notes().get_draft(actor_for(admin), v.note_id)
    assert (d["primary_experiment_state"], d["experiment_none_reason"]) == ("UNSET", None)


def test_formulation_link_requires_catalog_access(admin, project, make_user):
    from apps.authorization.models import PermissionGrant
    from apps.catalog.services import create_collection, create_formulation_version, register_formulation
    from apps.core.errors import PermissionDeniedError

    a = actor_for(admin)
    coll = create_collection(a, {"scope": "PERSONAL", "name": "배합"}, meta())
    f = register_formulation(a, {"collection_id": coll, "code": "F-0012", "name": "x"}, meta())
    fv = create_formulation_version(a, f, {"registration_status": "REFERENCE_ONLY"}, meta())
    v = create(admin, project)
    save(admin, v, {"primary_formulation_state": "LINKED", "primary_formulation_version_id": str(fv.id)})
    d = notes().get_draft(a, v.note_id)
    assert d["primary_formulation"] == {"id": str(fv.id), "code": "F-0012", "version_no": 1, "registration_status": "REFERENCE_ONLY"}

    writer = make_user()
    for action, own in (("notes.create", "ANY"), ("notes.edit", "SELF"), ("notes.draft.read", "SELF")):
        PermissionGrant.objects.create(user=writer, action=action, scope_type="PROJECT", scope_id=project, ownership=own)
    w = create(writer, project)
    with pytest.raises(PermissionDeniedError):
        save(writer, w, {"primary_formulation_state": "LINKED", "primary_formulation_version_id": str(fv.id)})


def test_patch_requires_matching_if_match(admin, project):
    from apps.core.errors import DomainError

    v = create(admin, project)
    with pytest.raises(DomainError) as e:
        notes().save_draft(actor_for(admin), v.note_id, {"title": "x"}, None, meta())
    assert (e.value.status, e.value.code) == (400, "VERSION_PRECONDITION_REQUIRED")
    v1 = save(admin, v, {"title": "첫 저장"})
    assert v1.draft_version == 1
    with pytest.raises(DomainError) as e:
        save(admin, v, {"title": "옛 버전 기준"})
    assert (e.value.status, e.value.code) == (412, "DRAFT_ETAG_MISMATCH")
    assert notes().get_draft(actor_for(admin), v.note_id)["title"] == "첫 저장"


def test_only_allowed_fields_and_project_is_fixed(admin, project, project2):
    from apps.core.errors import ValidationFailedError

    v = create(admin, project)
    for bad in ({"project_id": str(project2)}, {"author_user_id": "x"}, {"workflow_state": "FINALIZED"}):
        with pytest.raises(ValidationFailedError):
            save(admin, v, bad)


def test_work_date_is_separate_from_server_time(admin, project):
    from apps.notes.models import Note

    v = create(admin, project, work_date=dt.date(2026, 10, 18))
    created = Note.objects.get(id=v.note_id).created_at
    save(admin, v, {"work_date": "2024-01-05"})
    n = Note.objects.get(id=v.note_id)
    assert n.created_at == created
    assert notes().get_draft(actor_for(admin), v.note_id)["work_date"] == "2024-01-05"
    future = (dt.date.today() + dt.timedelta(days=30)).isoformat()
    res = notes().save_draft(actor_for(admin), v.note_id, {"work_date": future}, f'"draft-{v.note_id}-1"', meta())
    assert "FUTURE_WORK_DATE" in res.warnings


def test_daily_list_is_per_owner_date_and_excludes_void(admin, project, project2, make_user):
    from apps.authorization.models import PermissionGrant

    day = dt.date(2026, 10, 18)
    a = create(admin, project, work_date=day)
    b = create(admin, project2, work_date=day)
    create(admin, project, work_date=dt.date(2026, 10, 19))
    save(admin, a, {"title": "카드 A"})
    save(admin, b, {"title": "카드 B"})
    cards = notes().load_daily_notes(actor_for(admin), day).items
    assert sorted(c["title"] for c in cards) == ["카드 A", "카드 B"]
    assert {c["project_code"] for c in cards} == {"P-1", "P-2"}

    other = make_user()
    PermissionGrant.objects.create(user=other, action="notes.read", scope_type="PROJECT", scope_id=project)
    assert notes().load_daily_notes(actor_for(other), day).items == []  # 남의 초안은 별도 권한 없이는 안 보임

    notes().discard_draft(actor_for(admin), a.note_id, meta(reason="프로젝트 잘못 선택"))
    assert [c["title"] for c in notes().load_daily_notes(actor_for(admin), day).items] == ["카드 B"]
    # 날짜 조회는 저장된 업무일을 바꾸지 않는다
    assert notes().get_draft(actor_for(admin), b.note_id)["work_date"] == "2026-10-18"


def test_discard_requires_reason_and_keeps_record(admin, project):
    from apps.audit.models import AuditEvent
    from apps.core.errors import ValidationFailedError
    from apps.notes.models import Note

    v = create(admin, project)
    with pytest.raises(ValidationFailedError):
        notes().discard_draft(actor_for(admin), v.note_id, meta(reason=" "))
    notes().discard_draft(actor_for(admin), v.note_id, meta(reason="중복 작성"))
    n = Note.objects.get(id=v.note_id)
    assert n.lifecycle_state == "VOID"
    assert AuditEvent.objects.filter(action="note.voided", resource_id=v.note_id, reason="중복 작성").exists()


def test_other_users_draft_is_hidden_and_read_only(admin, project, make_user):
    from apps.authorization.models import PermissionGrant
    from apps.core.errors import NotFoundError, PermissionDeniedError

    v = create(admin, project)
    peer = make_user()
    for action, own in (("notes.edit", "SELF"), ("notes.draft.read", "SELF")):
        PermissionGrant.objects.create(user=peer, action=action, scope_type="PROJECT", scope_id=project, ownership=own)
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        notes().get_draft(actor_for(peer), v.note_id)
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        save(peer, v, {"title": "남의 초안"})


def test_responsibility_transfer_keeps_author(admin, project, make_user):
    from apps.authorization.models import PermissionGrant
    from apps.notes.models import Note, ResponsibilityTransfer

    v = create(admin, project)
    heir = make_user()
    for action, own in (("notes.edit", "SELF"), ("notes.draft.read", "SELF")):
        PermissionGrant.objects.create(user=heir, action=action, scope_type="PROJECT", scope_id=project, ownership=own)
    notes().transfer_responsibility(actor_for(admin), v.note_id, heir.id, meta(reason="퇴사 인계"))
    n = Note.objects.get(id=v.note_id)
    assert n.author_user_id == admin.id and n.responsible_user_id == heir.id
    assert ResponsibilityTransfer.objects.get(object_id=v.note_id).reason == "퇴사 인계"
    # 인계받은 담당자가 본인 권한으로 수정할 수 있다
    save(heir, v, {"title": "인계 후 작성"})


def test_handover_list_shows_numbers_not_draft_content(api, admin, project, make_user):
    """AT-051 인계 화면: 관리자는 초안 번호·작성자·담당자만 보고 Author에게만 넘길 수 있다(A-29, A-30)."""
    from apps.accounts.services import deactivate_user
    from apps.authorization.models import PermissionGrant
    from apps.core.errors import PermissionDeniedError

    def author(name):
        u = make_user(name)
        for action, own in (("notes.create", "ANY"), ("notes.edit", "SELF"), ("notes.draft.read", "SELF")):
            PermissionGrant.objects.create(user=u, action=action, scope_type="PROJECT", scope_id=project, ownership=own)
        return u

    leaver, heir = author("leaver"), author("heir")
    approver = make_user("approver")
    PermissionGrant.objects.create(user=approver, action="notes.review", scope_type="PROJECT", scope_id=project)
    v = create(leaver, project)
    save(leaver, v, {"title": "비공개 초안 제목"})
    deactivate_user(actor_for(admin), leaver.id, meta(reason="퇴사"))

    view = notes().list_handover(actor_for(admin), project)
    row = next(r for r in view["notes"] if r["note_id"] == str(v.note_id))
    assert row["responsible"]["is_active"] is False and row["author"]["id"] == str(leaver.id)
    assert "비공개 초안 제목" not in str(view)
    ids = {c["id"] for c in view["candidates"]}
    assert str(heir.id) in ids and str(approver.id) not in ids and str(leaver.id) not in ids
    with pytest.raises(PermissionDeniedError):
        notes().list_handover(actor_for(heir), project)

    a = api()
    a.login("admin")
    assert a.get(f"/api/v1/projects/{project}/handover").json()["data"]["notes"][0]["display_number"] == row["display_number"]
    res = a.post(f"/api/v1/users/{leaver.id}/responsibility-transfers",
                 {"object_type": "note", "object_id": str(v.note_id), "to_user_id": str(heir.id), "reason": "퇴사 인계"}, key="h-1")
    assert res.status_code == 204
    after = notes().list_handover(actor_for(admin), project)
    assert next(r for r in after["notes"] if r["note_id"] == str(v.note_id))["responsible"]["id"] == str(heir.id)


def test_notes_api_roundtrip(api, admin, project):
    a = api()
    a.login("admin")
    res = a.post("/api/v1/notes", {"project_id": str(project), "work_date": "2026-10-18"}, key="card-1")
    assert res.status_code == 201
    data = res.json()["data"]
    again = a.post("/api/v1/notes", {"project_id": str(project), "work_date": "2026-10-18"}, key="card-1")
    assert again.json()["data"]["note_id"] == data["note_id"]
    nid = data["note_id"]
    draft = a.get(f"/api/v1/notes/{nid}/draft")
    assert draft["ETag"] == data["etag"]
    no_match = a.patch(f"/api/v1/notes/{nid}/draft", {"title": "x"}, key="s1")
    assert no_match.status_code == 400
    ok = a.patch(f"/api/v1/notes/{nid}/draft", {"title": "업무 기록"}, key="s2", headers={"HTTP_IF_MATCH": data["etag"]})
    assert ok.status_code == 200 and ok["ETag"] == f'"draft-{nid}-1"'
    stale = a.patch(f"/api/v1/notes/{nid}/draft", {"title": "y"}, key="s3", headers={"HTTP_IF_MATCH": data["etag"]})
    assert stale.status_code == 412 and stale.json()["error"]["code"] == "DRAFT_ETAG_MISMATCH"
    day = a.get("/api/v1/notes?work_date=2026-10-18").json()["data"]
    assert [c["title"] for c in day["items"]] == ["업무 기록"]
    meta_res = a.get(f"/api/v1/notes/{nid}").json()["data"]
    assert "edit" in meta_res["allowed_actions"]
