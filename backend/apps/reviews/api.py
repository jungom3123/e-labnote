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
                               str(d.get("decision") or ""), str(d.get("reason") or ""))
    return mutation(s.decide_review(actor_of(request), rid, data, command_meta(request)))


@api_view(["GET"])
def reviewers(request, pid=None):
    return ok(list_reviewers(actor_of(request), pid))


@api_view(["GET"])
def notification_list(request):
    return ok(notifications.list_notifications(actor_of(request)))


@api_view(["POST"])
def notifications_read(request):
    """{"ids": [...]}이면 그 알림만, ids가 없으면 내 알림 전부를 읽음으로."""
    ids = request.data.get("ids") if isinstance(request.data, dict) else None
    n = notifications.mark_read_many(actor_of(request), ids if isinstance(ids, list) else None)
    return ok({"updated": n})


@api_view(["POST"])
def notifications_clear(request):
    return ok({"cleared": notifications.clear_read(actor_of(request))})


@api_view(["GET", "PUT"])
def notification_preferences(request):
    if request.method == "GET":
        return ok(notifications.get_preferences(actor_of(request)))
    return ok(notifications.set_preferences(actor_of(request), body(request), command_meta(request)))


@api_view(["GET"])
def notification_summary(request):
    return ok(notifications.unread_summary(actor_of(request)))


@api_view(["POST"])
def notification_read(request, nid):
    notifications.mark_read(actor_of(request), nid)
    return Response(status=204)


urlpatterns = [
    path("reviews", reviews),
    path("reviews/<uuid:rid>", review),
    path("reviews/<uuid:rid>/decisions", decisions),
    path("reviewers", reviewers),
    path("projects/<uuid:pid>/reviewers", reviewers),
    path("notifications", notification_list),
    path("notifications/read", notifications_read),
    path("notifications/clear", notifications_clear),
    path("notifications/preferences", notification_preferences),
    path("notifications/summary", notification_summary),
    path("notifications/<uuid:nid>/read", notification_read),
]
