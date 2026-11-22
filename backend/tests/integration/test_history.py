"""T10 — FR-012, FR-013 / AT-033, AT-034."""
import uuid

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
    project = create_project(actor_for(admin), ProjectInput("P1", "합성"), meta())
    other_project = create_project(actor_for(admin), ProjectInput("P2", "분석"), meta())
    grant_author(admin, project)
    grant_author(admin, other_project)
    writer, reviewer, reader = make_user("writer"), make_user("reviewer", approver=True), make_user("reader", approver=True)
    grant(writer, project, "notes.read", "notes.create", "notes.edit", "notes.submit", "notes.draft.read", "notes.amend", "comments.write")
    grant(reviewer, project, "notes.read", "notes.review", "comments.write")
    grant(reader, project, "notes.read")
    return type("W", (), {"admin": admin, "project": project, "other_project": other_project,
                          "writer": writer, "reviewer": reviewer, "reader": reader})


def finalized(world):
    v = complete_draft(world, legacy_project=world.project)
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
    u = make_user()  # 비활성 계정은 모든 역할이 있어도 거부
    u.is_active = False
    u.save()
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        add(u, v.note_id, "외부인")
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


def test_compare_is_open_to_any_logged_in_user_but_not_for_unknown_ids(world, make_user):
    from apps.core.errors import NotFoundError

    _, rev = finalized(world)
    assert history().compare_revisions(actor_for(make_user()), rev.id, rev.id)
    with pytest.raises(NotFoundError):
        history().compare_revisions(actor_for(make_user()), rev.id, uuid.uuid4())


# ---- 감사 ----

def test_audit_scope_is_separated(world, make_user):
    from apps.audit import queries
    from tests.conftest import new_experiment

    v, rev = finalized(world)
    new_experiment(world.admin, world.other_project, title="다른 프로젝트")

    everything = queries.list_events(actor_for(world.admin), {})
    actions = {e["action"] for e in everything}
    assert {"note.submitted", "review.approved", "experiment.created"} <= actions

    auditor = make_user("auditor")  # 변경 이력은 로그인 사용자 모두 열람(O-19 임시 기준)
    scoped = queries.list_events(actor_for(auditor), {"project_id": str(world.project)})
    assert {"note.submitted", "review.approved"} <= {e["action"] for e in scoped}
    assert "experiment.created" not in {e["action"] for e in scoped}
    assert all("snapshot" not in e and "text" not in e for e in scoped)  # 본문을 감사 조회에 복제하지 않는다
    assert "experiment.created" in {e["action"] for e in queries.list_events(actor_for(auditor), {"project_id": str(world.other_project)})}
    assert queries.list_events(actor_for(world.reader), {"project_id": str(world.project)})


def test_audit_events_carry_readable_target_labels(world):
    """변경 이력 화면은 ID 대신 보고서 번호·실험 번호를 보인다. 승인(개정본 대상)도 보고서 번호다."""
    from apps.audit import queries
    from apps.catalog.models import Experiment
    from apps.notes.models import Note
    from tests.conftest import new_experiment

    finalized(world)
    new_experiment(world.admin, world.project, title="이름 확인")
    events = queries.list_events(actor_for(world.admin), {})
    by_action = {e["action"]: e for e in events}

    submitted, approved, created = by_action["note.submitted"], by_action["review.approved"], by_action["experiment.created"]
    number = Note.objects.get(id=submitted["resource_id"]).display_number
    assert submitted["resource_label"] == number and approved["resource_label"] == number
    assert created["resource_label"] == Experiment.objects.get(id=created["resource_id"]).code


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


def test_body_diff_of_many_similar_lines_is_fast_and_line_based():
    # ndiff는 비슷하지만 다른 줄 500개에 수십 초, 4,000개에 RecursionError였다
    import time

    a = [f"| 시료 {i} | {i * 1.0001:.4f} |" for i in range(4000)]
    b = [f"| 시료 {i} | {i * 1.0002:.4f} |" for i in range(4000)]
    t = time.monotonic()
    ops = history().body_ops(a, b)
    assert time.monotonic() - t < 5
    assert len(ops) == sum(x != y for x, y in zip(a, b)) * 2
    assert history().body_ops(["가", "나", "다"], ["가", "라", "다", "마"]) == [
        {"op": "removed", "text": "나"}, {"op": "added", "text": "라"}, {"op": "added", "text": "마"}]
