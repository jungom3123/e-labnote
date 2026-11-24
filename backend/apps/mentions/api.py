from django.urls import path
from rest_framework.decorators import api_view

from apps.core.auth import actor_of
from apps.core.http import body, ok
from apps.mentions import services


@api_view(["POST"])
def resolve(request):
    return ok(services.resolve(actor_of(request), str(body(request).get("url") or "")))


@api_view(["GET"])
def labels(request):
    refs = [r for r in (request.query_params.get("refs") or "").split(",") if r]
    return ok(services.labels(actor_of(request), refs))


@api_view(["GET"])
def formulation_location(request, fid):
    return ok(services.formulation_location(actor_of(request), fid))


urlpatterns = [
    path("mentions/resolve", resolve),
    path("mentions/labels", labels),
    path("mentions/formulations/<uuid:fid>", formulation_location),
]
