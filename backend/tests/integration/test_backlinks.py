"""T53-d 멘션 백링크 댓글 (FR-035, A-218·A-220, D-90). AT-249(제출본 제목)·AT-252·AT-253."""
import pytest

from tests.conftest import actor_for, meta, new_experiment
from tests.integration.test_submission import complete_draft, decide, open_review, submit, world  # noqa: F401


def notes():
    from apps.notes import services

    return services


def mention(kind, ref, label="넣을 때 제목"):
    return {"type": "mention", "attrs": {"kind": kind, "id": str(ref), "label": label, "version_id": None}}


def body(*nodes):
    return {"type": "doc", "content": [{"type": "paragraph", "content": list(nodes)}]}


def backlinks(**target):
    from apps.comments.models import Comment

    return [(c.source_kind, c.revisions.get().text) for c in Comment.objects.filter(kind="BACKLINK", **target).order_by("created_at")]


@pytest.fixture
def ticket(world):
    from apps.tickets import services as tickets

    return tickets.create_ticket(actor_for(world.admin), {"project_id": str(world.project), "title": "근거 티켓"}, meta())["key"]


def test_submit_posts_backlinks_once_and_removal_on_amend(world, ticket):  # AT-252
    from apps.tickets.models import Ticket

    eid = new_experiment(world.admin, world.project, title="경도 실험")
    v = complete_draft(world)
    v = notes().save_draft(actor_for(world.writer), v.note_id, {"body_json": body(mention("experiment", eid), mention("ticket", ticket))}, v.etag, meta())
    rev = submit(world, v)
    t = Ticket.objects.get(project_id=world.project, seq=1)
    assert backlinks(experiment_id=eid) == [("note", "에서 이 실험을 멘션했어요.")]
    assert backlinks(ticket=t) == [("note", "에서 이 티켓을 멘션했어요.")]

    decide(world, open_review(rev.id).id, rev.id)
    amended = notes().start_amendment(actor_for(world.writer), v.note_id, rev.id, meta("정정"))
    v2 = notes().save_draft(actor_for(world.writer), v.note_id, {"body_json": body(mention("experiment", eid))}, amended.etag, meta())
    submit(world, v2)
    assert backlinks(experiment_id=eid) == [("note", "에서 이 실험을 멘션했어요.")]  # 그대로 있으면 다시 달지 않는다
    assert backlinks(ticket=t) == [("note", "에서 이 티켓을 멘션했어요."), ("note", "에서 이 티켓 멘션을 뺐어요.")]


def test_submitted_snapshot_keeps_submit_time_titles(world, ticket):  # AT-249
    from apps.notes.models import NoteRevision
    from apps.tickets import services as tickets

    v = complete_draft(world)
    v = notes().save_draft(actor_for(world.writer), v.note_id, {"body_json": body(mention("ticket", ticket))}, v.etag, meta())
    rev = submit(world, v)
    tickets.update_ticket(actor_for(world.admin), ticket, {"title": "나중 제목"}, 0, meta())
    node = NoteRevision.objects.get(id=rev.id).snapshot_json["body_json"]["content"][0]["content"][0]
    assert node["attrs"] == {"kind": "ticket", "id": ticket, "label": f"{ticket} 근거 티켓", "version_id": None}


def test_ticket_description_posts_backlinks_on_save(world, ticket):
    from apps.tickets import services as tickets

    eid = new_experiment(world.admin, world.project)
    a = actor_for(world.admin)
    tickets.update_ticket(a, ticket, {"description": body(mention("experiment", eid), mention("ticket", ticket))}, 0, meta())
    tickets.update_ticket(a, ticket, {"description": body(mention("experiment", eid))}, 1, meta())
    assert backlinks(experiment_id=eid) == [("ticket", "에서 이 실험을 멘션했어요.")]  # 자기 자신 멘션은 건너뛴다
