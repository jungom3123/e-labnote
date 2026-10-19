"""T20 — FR-020 후속 / AT-070: 처리됨·이전 버전 구분, 노트별 묶음, 사용자별 읽음, 권한 회수 시 제목 숨김."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_submission import complete_draft, decide, open_review, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db


def items(user):
    from apps.notifications.services import list_notifications

    return list_notifications(actor_for(user))


def test_review_request_states_follow_the_review(world):
    from apps.notes.services import resume_returned, save_draft

    v = complete_draft(world)
    first = submit(world, v)
    assert [n["state"] for n in items(world.reviewer)] == ["ACTION_NEEDED"]
    decide(world, open_review(first.id).id, first.id, decision="RETURN", reason="보완")
    assert [n["state"] for n in items(world.reviewer)] == ["PROCESSED"]
    w = actor_for(world.writer)
    d = resume_returned(w, v.note_id, meta())
    d = save_draft(w, v.note_id, {"result_summary": "보완한 결과"}, d.etag, meta())
    submit(world, d)
    states = {n["revision_no"]: n["state"] for n in items(world.reviewer)}
    assert states == {1: "PROCESSED", 2: "ACTION_NEEDED"}
    assert {n["state"] for n in items(world.writer)} == {"INFO"}  # 반려 안내


def test_older_open_request_is_marked_superseded(world):
    from apps.notes.models import NoteRevision
    from apps.reviews.models import ReviewRequest

    v = complete_draft(world)
    first = submit(world, v)
    # 이전 요청이 열린 채 새 개정본이 생긴 상황(데이터 이전·장애 복구 등)을 흉내 낸다
    note = NoteRevision.objects.get(id=first.id).note
    newer = NoteRevision.objects.create(note=note, revision_no=2, snapshot_json={"title": "v2"}, snapshot_hash="x" * 64,
                                        submitted_by_id=world.writer.id)
    type(note).objects.filter(id=note.id).update(latest_submitted_revision_id=newer.id)
    assert ReviewRequest.objects.get(note_revision_id=first.id).status == "OPEN"
    assert items(world.reviewer)[0]["state"] == "SUPERSEDED"


def test_grouped_by_note_and_read_is_per_user(world):
    from apps.notifications.services import mark_read_many

    a, b = complete_draft(world), complete_draft(world)
    submit(world, a)
    submit(world, b)
    got = items(world.reviewer)
    assert len({n["group"] for n in got}) == 2 and all(n["group"] == n["note_id"] for n in got)
    mark_read_many(actor_for(world.reviewer), [got[0]["id"]])
    assert sorted(n["read"] for n in items(world.reviewer)) == [False, True]
    mark_read_many(actor_for(world.reviewer), None)  # 모두 읽음
    assert all(n["read"] for n in items(world.reviewer))


def test_cannot_mark_someone_elses_notifications(world):
    from apps.notifications.services import mark_read_many

    submit(world, complete_draft(world))
    mark_read_many(actor_for(world.writer), [items(world.reviewer)[0]["id"]])
    assert items(world.reviewer)[0]["read"] is False


def test_revoked_access_hides_title_and_groups_as_restricted(world):
    from apps.authorization.models import PermissionGrant

    submit(world, complete_draft(world))
    PermissionGrant.objects.filter(user=world.reviewer).delete()
    n = items(world.reviewer)[0]
    assert n["accessible"] is False and n["title"] is None and n["display_number"] is None
    assert n["group"] == "restricted" and n["state"] == "UNKNOWN"
