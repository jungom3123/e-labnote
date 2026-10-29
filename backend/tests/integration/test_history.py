"""T10 — FR-012, FR-013 / AT-033, AT-034."""
import pytest

from tests.conftest import actor_for, grant_author, meta
from tests.integration.test_submission import _attach, complete_draft, decide, grant, open_review, submit

pytestmark = pytest.mark.django_db


def comments():
    from apps.comments import services

    return services


def history():
    from apps.notes import diff

    return diff


@pytest.fixture
def world(make_user, settings, tmp_path):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None
    admin = make_user("admin", admin=True)
    project = create_project(actor_for(admin), ProjectInput("P-1", "합성"), meta())
    other_project = create_project(actor_for(admin), ProjectInput("P-2", "분석"), meta())
    grant_author(admin, project)
    grant_author(admin, other_project)
    writer, reviewer, reader = make_user("writer"), make_user("reviewer"), make_user("reader")
    grant(writer, project, "notes.read", "notes.create", "notes.edit", "notes.submit", "notes.draft.read", "notes.amend", "comments.write")
    grant(reviewer, project, "notes.read", "notes.review", "comments.write")
    grant(reader, project, "notes.read")
    return type("W", (), {"admin": admin, "project": project, "other_project": other_project,
                          "writer": writer, "reviewer": reviewer, "reader": reader})


def finalized(world):
    v = complete_draft(world)
    rev = submit(world, v)
    decide(world, open_review(rev.id).id, rev.id)
    return v, rev


def add(user, note_id, text, target=None):
    from apps.comments.contracts import CommentInput

    return comments().add_comment(actor_for(user), note_id, CommentInput(text, target), meta())


# ---- 댓글 ----

def test_comment_requires_write_grant_and_note_access(world, make_user):
    from apps.core.errors import NotFoundError, PermissionDeniedError

    v, rev = finalized(world)
    cid = add(world.reviewer, v.note_id, "단위를 확인해 주세요.", rev.id)
    listed = comments().list_comments(actor_for(world.reader), v.note_id)
    assert [(c["text"], c["target_revision_no"]) for c in listed] == [("단위를 확인해 주세요.", 1)]
    with pytest.raises(PermissionDeniedError):  # 열람만 가능
        add(world.reader, v.note_id, "의견")
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        add(make_user(), v.note_id, "외부인")
    assert cid


def test_comment_revision_and_withdrawal_keep_original(world):
    from apps.comments.models import CommentRevision
    from apps.core.errors import DomainError, PermissionDeniedError

    v, rev = finalized(world)
    cid = add(world.reviewer, v.note_id, "첫 의견")
    r = comments().revise_comment(actor_for(world.reviewer), cid, "고친 의견", 1, meta())
    assert r.version == 2
    with pytest.raises(DomainError) as e:
        comments().revise_comment(actor_for(world.reviewer), cid, "옛 버전 기준", 1, meta())
    assert e.value.status == 409
    with pytest.raises(PermissionDeniedError):
        comments().revise_comment(actor_for(world.writer), cid, "남의 의견 수정", 2, meta())
    comments().withdraw_comment(actor_for(world.reviewer), cid, meta())
    listed = comments().list_comments(actor_for(world.reader), v.note_id)
    assert listed[0]["withdrawn"] is True and listed[0]["text"] is None
    hist = comments().comment_history(actor_for(world.reader), cid)
    assert [h["text"] for h in hist] == ["첫 의견", "고친 의견"]
    with pytest.raises(PermissionError):
        CommentRevision.objects.first().delete()


def test_comments_are_not_part_of_finalized_body(world):
    from apps.notes.models import NoteRevision

    v, rev = finalized(world)
    before = NoteRevision.objects.get(id=rev.id).snapshot_hash
    add(world.reviewer, v.note_id, "후속 의견: 재측정 예정", rev.id)
    r = NoteRevision.objects.get(id=rev.id)
    assert r.snapshot_hash == before and "후속 의견" not in str(r.snapshot_json)
    from apps.notes.services import get_revision

    assert "comments" not in get_revision(actor_for(world.reader), v.note_id, rev.id)


# ---- 변경 비교 ----

def test_compare_revisions_shows_field_body_and_attachment_changes(world):
    from apps.notes import services as notes

    v = complete_draft(world, body_json={"blocks": [{"type": "paragraph", "text": "온도 80도"}, {"type": "paragraph", "text": "시간 2시간"}]})
    v, att1 = _attach(world, v, "a.txt", b"first")
    rev1 = submit(world, v)
    decide(world, open_review(rev1.id).id, rev1.id, decision="RETURN", reason="보완")
    w = actor_for(world.writer)
    view = notes.resume_returned(w, v.note_id, meta())
    view = notes.save_draft(w, v.note_id, {
        "result_summary": "1250 cP로 정정",
        "body_json": {"blocks": [{"type": "paragraph", "text": "온도 85도"}, {"type": "paragraph", "text": "시간 2시간"}]},
    }, view.etag, meta())
    from apps.notes.models import DraftAttachment

    old = DraftAttachment.objects.get(note_id=v.note_id)
    notes.remove_attachment(w, v.note_id, old.id, meta())
    view, att2 = _attach(world, view, "b.txt", b"second")
    rev2 = submit(world, view)

    d = history().compare_revisions(actor_for(world.reader), rev1.id, rev2.id)
    assert d["from"]["revision_no"] == 1 and d["to"]["revision_no"] == 2
    changed = {c["field"]: c for c in d["fields"]}
    assert changed["result_summary"]["before"] == "자료 정리 결과를 기록함" and changed["result_summary"]["after"] == "1250 cP로 정정"
    assert "title" not in changed
    assert {"op": "removed", "text": "온도 80도"} in d["body"] and {"op": "added", "text": "온도 85도"} in d["body"]
    assert [a["asset_version_id"] for a in d["attachments"]["removed"]] == [att1["version_id"]]
    assert [a["asset_version_id"] for a in d["attachments"]["added"]] == [att2["version_id"]]


def test_compare_rejects_revisions_of_different_notes_or_projects(world):
    from apps.core.errors import DomainError

    _, rev_a = finalized(world)
    _, rev_b = finalized(world)
    with pytest.raises(DomainError):
        history().compare_revisions(actor_for(world.reader), rev_a.id, rev_b.id)


def test_compare_requires_access(world, make_user):
    from apps.core.errors import NotFoundError

    _, rev = finalized(world)
    with pytest.raises(NotFoundError):
        history().compare_revisions(actor_for(make_user()), rev.id, rev.id)


# ---- 감사 ----

def test_audit_scope_is_separated(world, make_user):
    from apps.audit import queries
    from apps.authorization.models import PermissionGrant
    from apps.catalog.services import register_experiment
    from apps.core.errors import PermissionDeniedError

    v, rev = finalized(world)
    register_experiment(actor_for(world.admin), {"project_id": world.other_project, "code": "E", "title": "다른 프로젝트"}, meta())

    everything = queries.list_events(actor_for(world.admin), {})
    actions = {e["action"] for e in everything}
    assert {"note.submitted", "review.approved", "experiment.registered", "permission.changed"} <= actions

    auditor = make_user("auditor")
    PermissionGrant.objects.create(user=auditor, action="audit.read", scope_type="PROJECT", scope_id=world.project)
    scoped = queries.list_events(actor_for(auditor), {"project_id": str(world.project)})
    assert {"note.submitted", "review.approved"} <= {e["action"] for e in scoped}
    assert "experiment.registered" not in {e["action"] for e in scoped}
    assert all("snapshot" not in e and "text" not in e for e in scoped)  # 본문을 감사 조회에 복제하지 않는다
    with pytest.raises(PermissionDeniedError):
        queries.list_events(actor_for(auditor), {"project_id": str(world.other_project)})
    with pytest.raises(PermissionDeniedError):
        queries.list_events(actor_for(auditor), {})  # 시스템 전체는 SYSTEM 권한만
    with pytest.raises(PermissionDeniedError):
        queries.list_events(actor_for(world.reader), {"project_id": str(world.project)})


def test_audit_api_is_read_only(api, world):
    a = api()
    a.login("admin")
    res = a.get("/api/v1/audit-events")
    assert res.status_code == 200 and res.json()["data"]["items"]
    first = res.json()["data"]["items"][0]["id"]
    assert a.delete(f"/api/v1/audit-events/{first}").status_code in (404, 405)
    assert a.post("/api/v1/audit-events", {"action": "forged"}).status_code == 405


def test_history_api(api, world):
    v, rev = finalized(world)
    r = api()
    r.login("reviewer")
    res = r.post(f"/api/v1/notes/{v.note_id}/comments", {"text": "API 의견", "target_revision_id": str(rev.id)}, key="c1")
    assert res.status_code == 201
    cid = res.json()["data"]["id"]
    assert r.post(f"/api/v1/comments/{cid}/revisions", {"text": "API 의견 수정", "expected_comment_version": 1}, key="c2").status_code == 200
    assert r.post(f"/api/v1/comments/{cid}/withdraw", {}, key="c3").status_code == 204
    listed = r.get(f"/api/v1/notes/{v.note_id}/comments").json()["data"]
    assert listed[0]["withdrawn"] is True
    diff = r.get(f"/api/v1/notes/{v.note_id}/diff?from={rev.id}&to={rev.id}").json()["data"]
    assert diff["fields"] == [] and diff["body"] == []
