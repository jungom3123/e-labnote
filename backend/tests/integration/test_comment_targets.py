"""T53-b 실험·티켓 댓글 (FR-012·FR-035, A-220). 보고서 의견과 같은 수정·철회·이력 규칙."""
import pytest
from django.db import IntegrityError, transaction

from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError
from tests.conftest import actor_for, meta, new_experiment


def svc():
    from apps.comments import services

    return services


@pytest.fixture
def world(make_user):
    from apps.projects import services as projects
    from apps.tickets import services as tickets

    owner, other = make_user(), make_user()
    a = actor_for(owner)
    pid = projects.create_project(a, projects.ProjectInput("CT1", "댓글 시험"), meta())
    key = tickets.create_ticket(a, {"project_id": str(pid), "title": "댓글 티켓"}, meta())["key"]
    return owner, other, pid, key


def test_experiment_comments_follow_experiment_visibility(world):
    owner, other, pid, _ = world
    eid = new_experiment(owner, pid, title="공개 실험")
    cid = svc().add_experiment_comment(actor_for(other), eid, "결과가 좋아요", meta())
    rows = svc().list_experiment_comments(actor_for(owner), eid)
    assert [(r["id"], r["text"], r["kind"]) for r in rows] == [(str(cid), "결과가 좋아요", "USER")]
    svc().revise_comment(actor_for(other), cid, "결과가 아주 좋아요", 1, meta())
    assert svc().list_experiment_comments(actor_for(owner), eid)[0]["edited"] is True

    draft = new_experiment(owner, pid, submit=False, title="초안")
    with pytest.raises(NotFoundError):  # 남의 초안 실험은 있는지도 숨긴다
        svc().add_experiment_comment(actor_for(other), draft, "엿보기", meta())


def test_ticket_comments_need_ticket_write(world, make_user):
    from apps.authorization.models import PermissionGrant

    owner, other, _, key = world
    svc().add_ticket_comment(actor_for(other), key.lower(), "제가 맡을게요", meta())
    assert [r["text"] for r in svc().list_ticket_comments(actor_for(owner), key)] == ["제가 맡을게요"]
    nobody = make_user()
    PermissionGrant.objects.filter(user=nobody, action="role.author").delete()
    assert len(svc().list_ticket_comments(actor_for(nobody), key)) == 1
    with pytest.raises(PermissionDeniedError):
        svc().add_ticket_comment(actor_for(nobody), key, "x", meta())


def test_backlink_comments_cannot_be_revised_or_withdrawn(world):
    from apps.comments.models import Comment, CommentRevision

    owner, _, _, key = world
    t = svc()._visible_ticket(actor_for(owner), key)
    c = Comment.objects.create(ticket=t, author=owner, kind="BACKLINK", source_kind="note", source_id="x")
    CommentRevision.objects.create(comment=c, version_no=1, text="멘션했어요", actor=owner)
    with pytest.raises(StateConflictError):
        svc().revise_comment(actor_for(owner), c.id, "고침", 1, meta())
    with pytest.raises(StateConflictError):
        svc().withdraw_comment(actor_for(owner), c.id, meta())
    assert svc().list_ticket_comments(actor_for(owner), key)[0]["source"] == {"kind": "note", "id": "x"}


def test_comment_has_exactly_one_target(world):
    from apps.comments.models import Comment

    owner, _, pid, _ = world
    eid = new_experiment(owner, pid)
    with pytest.raises(IntegrityError), transaction.atomic():
        Comment.objects.create(author=owner)
    with pytest.raises(IntegrityError), transaction.atomic():
        Comment.objects.create(author=owner, experiment_id=eid, ticket=svc()._visible_ticket(actor_for(owner), "CT1-1"))


def test_http_experiment_and_ticket_comments(api, world):
    owner, _, pid, key = world
    eid = new_experiment(owner, pid)
    c = api()
    c.login(owner.login_name)
    assert c.post(f"/api/v1/experiments/{eid}/comments", {"text": "실험 댓글"}, key="e1").status_code == 201
    assert c.post(f"/api/v1/tickets/{key}/comments", {"text": "티켓 댓글"}, key="t1").status_code == 201
    assert c.get(f"/api/v1/experiments/{eid}/comments").json()["data"][0]["text"] == "실험 댓글"
    assert c.get(f"/api/v1/tickets/{key}/comments").json()["data"][0]["text"] == "티켓 댓글"
