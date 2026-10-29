from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.authorization import services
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
def permission_grants(request, user_id):
    actor = actor_of(request)
    if request.method == "GET":
        return ok({**services.manageable_grants(actor, user_id), "catalog": services.catalog(), "roles": services.role_presets()})
    data = body(request)
    reason = data.get("reason")
    epoch = data.get("expected_authz_epoch")
    if not isinstance(reason, str) or not reason.strip():
        raise DomainError(fields={"reason": "변경 사유를 입력하세요."})
    if not isinstance(epoch, int) or isinstance(epoch, bool):
        raise DomainError("expected_authz_epoch가 필요합니다.")
    meta = command_meta(request, reason=reason.strip())
    r = services.replace_grants(actor, user_id, data.get("grants"), epoch, meta)
    return ok({"resource_id": str(r.resource_id), "version": r.version, "replayed": r.replayed})


@api_view(["POST"])
def preview(request):
    data = body(request)
    try:
        from uuid import UUID

        user_id = UUID(str(data.get("user_id")))
    except ValueError:
        raise DomainError(fields={"user_id": "대상 사용자를 선택하세요."})
    return ok(services.preview_grants(actor_of(request), user_id, data.get("grants")))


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
    path("users/<uuid:user_id>/permission-grants", permission_grants),
    path("permissions/preview", preview),
    path("roles", roles),
    path("roles/<str:name>", role_detail),
]
