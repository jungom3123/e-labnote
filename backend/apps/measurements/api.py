from django.urls import path
from rest_framework.decorators import api_view

from apps.core.auth import actor_of, command_meta
from apps.core.http import body, created, mutation, ok
from apps.measurements import services as s


def _flag(request, name) -> bool:
    return request.query_params.get(name, "").lower() in ("1", "true")


@api_view(["GET", "POST"])
def items(request):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.list_items(actor, request.query_params.get("q", ""), _flag(request, "include_inactive")))
    return created(s.create_item(actor, body(request), command_meta(request)))


@api_view(["PATCH"])
def item(request, iid):
    return mutation(s.update_item(actor_of(request), iid, body(request), command_meta(request)))


@api_view(["GET", "POST"])
def templates(request):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.list_templates(actor, _flag(request, "include_inactive")))
    return created(s.create_template(actor, body(request), command_meta(request)))


@api_view(["GET"])
def template(request, tid):
    return ok(s.get_template(actor_of(request), tid))


@api_view(["POST"])
def versions(request, tid):
    v = s.create_template_version(actor_of(request), tid, body(request), command_meta(request))
    return ok({"id": str(v.id), "version_no": v.version}, status=201)


@api_view(["POST"])
def retire(request, tid):
    reason = str(body(request).get("reason") or "").strip() or None
    return mutation(s.retire_template(actor_of(request), tid, command_meta(request, reason=reason)))


urlpatterns = [
    path("measurement-items", items),
    path("measurement-items/<uuid:iid>", item),
    path("measurement-templates", templates),
    path("measurement-templates/<uuid:tid>", template),
    path("measurement-templates/<uuid:tid>/versions", versions),
    path("measurement-templates/<uuid:tid>/retire", retire),
]
