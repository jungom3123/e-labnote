from django.http import HttpResponse
from django.urls import path
from django.utils import timezone
from rest_framework.decorators import api_view

from apps.analytics import comparisons as c
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.auth import actor_of, command_meta
from apps.core.contracts import CommandMeta
from apps.core.errors import request_id_of
from apps.core.http import body, ok, version


@api_view(["POST"])
def pivot(request):
    actor = actor_of(request)
    authorize(actor, "catalog.read", SYSTEM)
    return ok(c.pivot(actor, c.clean(body(request))))


@api_view(["POST"])
def pivot_csv(request):
    actor = actor_of(request)
    authorize(actor, "exports.create", SYSTEM)
    meta = CommandMeta(request_id=request_id_of(request), idempotency_key="-")  # CSV는 요청키 없이 부른다(5.2)
    res = HttpResponse(c.export_csv(actor, c.clean(body(request)), meta, request.query_params.get("summary") != "0"), content_type="text/csv; charset=utf-8")
    res["Content-Disposition"] = f'attachment; filename="comparison-{timezone.localdate():%Y%m%d}.csv"'
    res["Cache-Control"] = "private, no-store"
    res["X-Content-Type-Options"] = "nosniff"
    return res


@api_view(["GET", "POST"])
def comparisons(request):
    if request.method == "GET":
        return ok(c.list_comparisons(actor_of(request)))
    return ok(c.create_comparison(actor_of(request), body(request), command_meta(request)), status=201)


@api_view(["GET", "PUT", "DELETE"])
def comparison(request, cid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(c.get_comparison(actor, cid))
    if request.method == "PUT":
        c.authorize_owner(actor, cid)
        d = body(request)
        return ok(c.update_comparison(actor, cid, d, version(d, "expected_row_version"), command_meta(request)))
    c.delete_comparison(actor, cid, command_meta(request))
    return HttpResponse(status=204)


urlpatterns = [
    path("comparisons/pivot", pivot),
    path("comparisons/pivot.csv", pivot_csv),
    path("comparisons", comparisons),
    path("comparisons/<uuid:cid>", comparison),
]
