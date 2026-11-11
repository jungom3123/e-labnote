"""T07 — FR-005, FR-006, FR-007 / AT-012, AT-013, AT-015(서버), AT-016, AT-017, AT-051."""
import datetime as dt

import pytest

from tests.conftest import actor_for, grant_author, meta

pytestmark = pytest.mark.django_db


def notes():
    from apps.notes import services

    return services


def create(user, project=None, key=None, **kw):  # project는 옛 호출 모양 유지용 — 보고서는 프로젝트 없이 만든다(T32)
    from apps.notes.contracts import DraftCreateInput

    return notes().create_note(actor_for(user), DraftCreateInput(**kw), meta(key))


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


def test_nothing_but_a_click_creates_draft(admin, project):
    v = create(admin, work_date=dt.date(2026, 10, 18))
    d = notes().get_draft(actor_for(admin), v.note_id)
    assert d["display_number"].endswith("-1") and d["project_id"] is None
    assert d["title"] == "" and d["result_summary"] == ""
    assert d["experiments_state"] == "UNSET" and "primary_experiment_state" not in d
    assert d["work_date"] == "2026-10-18" and d["workflow_state"] == "DRAFT"
    assert v.draft_version == 0 and v.etag == f'"draft-{v.note_id}-0"'


def test_same_creation_key_returns_same_note(admin, project):
    from apps.notes.models import Note

    a = create(admin, project, key="card-1")
    b = create(admin, project, key="card-1")
    c = create(admin, project, key="card-2")
    assert a.note_id == b.note_id != c.note_id
    assert Note.objects.count() == 2


def test_display_numbers_count_per_initials_and_day_and_stay_stable(admin, project):
    a, b, c = create(admin), create(admin), create(admin)
    d = notes().get_draft
    nums = [d(actor_for(admin), x.note_id)["display_number"] for x in (a, b, c)]
    assert [n.rsplit("-", 1)[1] for n in nums] == ["1", "2", "3"] and len({n.rsplit("-", 1)[0] for n in nums}) == 1
    save(admin, a, {"title": "새 제목", "work_date": "2026-01-02"})
    assert d(actor_for(admin), a.note_id)["display_number"] == nums[0]


def test_create_requires_author_role(admin, project, make_user):
    from apps.core.errors import PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        create(make_user(approver=True))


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


def test_same_experiment_in_many_reports_from_any_project(admin, project, project2):
    from apps.notes.excerpts import add_excerpt
    from tests.conftest import new_experiment

    a = actor_for(admin)
    exp, other = new_experiment(admin, project, work_date="2026-04-01"), new_experiment(admin, project2)
    for _ in range(2):
        v = create(admin)
        add_excerpt(a, v.note_id, {"expected_draft_version": 0, "experiment_id": str(exp), "parts": []}, meta())
        assert notes().get_draft(a, v.note_id)["experiments"][0]["code"] == "P-1-T260401"
    v = create(admin)
    add_excerpt(a, v.note_id, {"expected_draft_version": 0, "experiment_id": str(other), "parts": []}, meta())  # 다른 프로젝트 실험도 된다(A-51)


def test_old_primary_keys_are_not_editable_and_no_experiments_must_be_bool(admin, project):
    from apps.core.errors import ValidationFailedError

    v = create(admin)
    for bad in ({"primary_experiment_state": "LINKED"}, {"primary_formulation_version_id": None}, {"no_experiments": "yes"}):
        with pytest.raises(ValidationFailedError):
            save(admin, v, bad)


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


def test_report_list_shows_own_drafts_only_and_excludes_void(admin, project, make_user):
    a, b = create(admin), create(admin)
    save(admin, a, {"title": "보고 A"})
    save(admin, b, {"title": "보고 B"})
    assert sorted(c["title"] for c in notes().list_reports(actor_for(admin), {})) == ["보고 A", "보고 B"]
    other = make_user()
    grant_author(other, project)
    assert notes().list_reports(actor_for(other), {}) == []  # 남의 초안은 같은 Author도 못 봄
    notes().discard_draft(actor_for(admin), a.note_id, meta(reason="잘못 만듦"))
    assert [c["title"] for c in notes().list_reports(actor_for(admin), {})] == ["보고 B"]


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
    from apps.core.errors import NotFoundError, PermissionDeniedError

    v = create(admin, project)
    peer = make_user()
    grant_author(peer, project)
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        notes().get_draft(actor_for(peer), v.note_id)
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        save(peer, v, {"title": "남의 초안"})


def test_responsibility_transfer_keeps_author(admin, project, make_user):
    from apps.notes.models import Note, ResponsibilityTransfer

    v = create(admin, project)
    heir = make_user()
    grant_author(heir, project)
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
        grant_author(u, project)
        return u

    leaver, heir = author("leaver"), author("heir")
    approver = make_user("approver", approver=True)
    v = create(leaver, project)
    from tests.integration.test_submission import as_legacy_note

    as_legacy_note(v.note_id, project)  # 프로젝트 인계 목록은 옛 노트만 담는다(프로젝트 없는 보고서는 GET /notes/handover)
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
    res = a.post("/api/v1/notes", {"work_date": "2026-10-18"}, key="card-1")
    assert res.status_code == 201
    data = res.json()["data"]
    again = a.post("/api/v1/notes", {"work_date": "2026-10-18"}, key="card-1")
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
    day = a.get("/api/v1/notes").json()["data"]
    assert [c["title"] for c in day["items"]] == ["업무 기록"]
    meta_res = a.get(f"/api/v1/notes/{nid}").json()["data"]
    assert "edit" in meta_res["allowed_actions"]
