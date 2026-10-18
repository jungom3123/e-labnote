from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.core.auth import actor_of, command_meta
from apps.core.http import body, created, mutation, ok, query
from apps.templates import services as s


@api_view(["GET", "POST"])
def templates(request):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.list_templates(actor, query(request, "collection_id")))
    return created(s.create_template(actor, body(request), command_meta(request)))


@api_view(["POST"])
def versions(request, tid):
    v = s.create_template_version(actor_of(request), tid, body(request), command_meta(request))
    return ok({"id": str(v.id), "version_no": v.version}, status=201)


@api_view(["GET"])
def version(request, vid):
    return ok(s.version_for_new_note(actor_of(request), vid))


@api_view(["POST"])
def retire(request, tid):
    reason = str(body(request).get("reason") or "").strip() or None
    return mutation(s.retire_template(actor_of(request), tid, command_meta(request, reason=reason)))


@api_view(["POST"])
def make_default(request, tid):
    s.set_default_template(actor_of(request), tid, command_meta(request))
    return Response(status=204)


urlpatterns = [
    path("templates", templates),
    path("templates/<uuid:tid>/versions", versions),
    path("templates/<uuid:tid>/retire", retire),
    path("templates/<uuid:tid>/default", make_default),
    path("template-versions/<uuid:vid>", version),
]
