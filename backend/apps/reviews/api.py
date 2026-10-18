from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.core.auth import actor_of, command_meta
from apps.core.http import body, mutation, ok, version
from apps.notes.services import list_reviewers
from apps.notifications import services as notifications
from apps.reviews import services as s
from apps.reviews.contracts import ReviewDecisionInput


@api_view(["GET"])
def reviews(request):
    return ok(s.list_my_reviews(actor_of(request)))


@api_view(["GET"])
def review(request, rid):
    res = ok(s.get_review(actor_of(request), rid))
    res["Cache-Control"] = "private, no-store"
    return res


@api_view(["POST"])
def decisions(request, rid):
    d = body(request)
    data = ReviewDecisionInput(version(d, "expected_review_version"), str(d.get("target_revision_id") or ""),
                               str(d.get("decision") or ""), str(d.get("reason") or ""), d.get("auth_event_id"))
    return mutation(s.decide_review(actor_of(request), rid, data, command_meta(request)))


@api_view(["GET"])
def reviewers(request, pid):
    return ok(list_reviewers(actor_of(request), pid))


@api_view(["GET"])
def notification_list(request):
    return ok(notifications.list_notifications(actor_of(request)))


@api_view(["POST"])
def notification_read(request, nid):
    notifications.mark_read(actor_of(request), nid)
    return Response(status=204)


urlpatterns = [
    path("reviews", reviews),
    path("reviews/<uuid:rid>", review),
    path("reviews/<uuid:rid>/decisions", decisions),
    path("projects/<uuid:pid>/reviewers", reviewers),
    path("notifications", notification_list),
    path("notifications/<uuid:nid>/read", notification_read),
]
