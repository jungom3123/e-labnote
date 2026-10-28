from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.core.auth import actor_of, command_meta
from apps.core.http import body, ok
from apps.operations import services as s
from apps.operations.models import MaintenanceState


@api_view(["GET"])
def status(request):
    res = ok(s.collect_operations(actor_of(request)))
    res["Cache-Control"] = "private, no-store"
    return res


@api_view(["GET"])
def health(request):
    """헤더 연결 신호용. 로그인한 누구나. DB를 한 번 읽고(실패 시 500) 점검 여부만 돌려준다."""
    res = ok({"maintenance": MaintenanceState.is_active()})
    res["Cache-Control"] = "no-store"
    return res


@api_view(["GET"])
def jobs(request):
    return ok(s.list_jobs(actor_of(request)))


@api_view(["POST"])
def retry(request, jid):
    s.retry_job(actor_of(request), jid, command_meta(request))
    return Response(status=204)


@api_view(["GET", "POST"])
def backups(request):
    if request.method == "GET":
        res = ok(s.list_backups(actor_of(request)))
        res["Cache-Control"] = "private, no-store"
        return res
    return ok(s.request_backup(actor_of(request), body(request).get("target"), command_meta(request)), status=202)


@api_view(["POST"])
def maintenance(request):
    d = body(request)
    s.set_maintenance(actor_of(request), bool(d.get("active")), command_meta(request, reason=str(d.get("reason") or "") or None))
    return Response(status=204)


urlpatterns = [
    path("health", health),
    path("operations/status", status),
    path("operations/jobs", jobs),
    path("operations/jobs/<uuid:jid>/retry", retry),
    path("operations/maintenance", maintenance),
    path("operations/backups", backups),
]
