from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.authorization import access, services
from apps.authorization.roles import list_roles, replace_role, require_role_viewer
from apps.core.auth import actor_of, command_meta
from apps.core.errors import DomainError


def ok(data, status=200):
    return Response({"data": data, "meta": {}}, status=status)


def body(request) -> dict:
    return request.data if isinstance(request.data, dict) else {}


@api_view(["GET"])
def my_capabilities(request):
    return ok(services.capabilities(actor_of(request)))


@api_view(["GET", "PUT"])
def user_access(request, user_id):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(access.user_access(actor, user_id))
    data = body(request)
    reason = data.get("reason")
    epoch = data.get("expected_authz_epoch")
    if not isinstance(reason, str) or not reason.strip():
        raise DomainError(fields={"reason": "변경 사유를 입력하세요."})
    if not isinstance(epoch, int) or isinstance(epoch, bool):
        raise DomainError("expected_authz_epoch가 필요합니다.")
    meta = command_meta(request, reason=reason.strip())
    r = access.replace_access(actor, user_id, data, epoch, meta)
    return ok({"resource_id": str(r.resource_id), "version": r.version, "replayed": r.replayed})


@api_view(["POST"])
def user_access_preview(request, user_id):
    return ok(access.preview_access(actor_of(request), user_id, body(request)))


@api_view(["GET"])
def roles(request):
    require_role_viewer(actor_of(request))
    return ok({"roles": list_roles(), "catalog": services.catalog()})


@api_view(["PUT"])
def role_detail(request, name):
    data = body(request)
    reason = data.get("reason")
    version = data.get("expected_version")
    if not isinstance(reason, str) or not reason.strip():
        raise DomainError(fields={"reason": "변경 사유를 입력하세요."})
    if not isinstance(version, int) or isinstance(version, bool):
        raise DomainError("expected_version이 필요합니다.")
    meta = command_meta(request, reason=reason.strip())
    r = replace_role(actor_of(request), name, data.get("grants"), version, meta)
    return ok({"resource_id": name, "version": r.version, "replayed": r.replayed})


urlpatterns = [
    path("me/capabilities", my_capabilities),
    path("users/<uuid:user_id>/access", user_access),
    path("users/<uuid:user_id>/access/preview", user_access_preview),
    path("roles", roles),
    path("roles/<str:name>", role_detail),
]
