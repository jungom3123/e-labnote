from uuid import UUID

from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.comments import services as s
from apps.comments.contracts import CommentInput
from apps.core.auth import actor_of, command_meta
from apps.core.errors import DomainError
from apps.core.http import body, created, mutation, ok, version


@api_view(["GET", "POST"])
def note_comments(request, nid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.list_comments(actor, nid))
    d = body(request)
    target = d.get("target_revision_id")
    try:
        target = UUID(str(target)) if target else None
    except ValueError:
        raise DomainError(fields={"target_revision_id": "ID 형식이 올바르지 않아요."})
    return created(s.add_comment(actor, nid, CommentInput(str(d.get("text") or ""), target), command_meta(request)))


@api_view(["GET", "POST"])
def experiment_comments(request, eid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.list_experiment_comments(actor, eid))
    return created(s.add_experiment_comment(actor, eid, str(body(request).get("text") or ""), command_meta(request)))


@api_view(["GET", "POST"])
def ticket_comments(request, key):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.list_ticket_comments(actor, key))
    return created(s.add_ticket_comment(actor, key, str(body(request).get("text") or ""), command_meta(request)))


@api_view(["GET", "POST"])
def comment_revisions(request, cid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.comment_history(actor, cid))
    d = body(request)
    return mutation(s.revise_comment(actor, cid, d.get("text"), version(d, "expected_comment_version"), command_meta(request)))


@api_view(["POST"])
def withdraw(request, cid):
    s.withdraw_comment(actor_of(request), cid, command_meta(request))
    return Response(status=204)


urlpatterns = [
    path("notes/<uuid:nid>/comments", note_comments),
    path("experiments/<uuid:eid>/comments", experiment_comments),
    path("tickets/<str:key>/comments", ticket_comments),
    path("comments/<uuid:cid>/revisions", comment_revisions),
    path("comments/<uuid:cid>/withdraw", withdraw),
]
