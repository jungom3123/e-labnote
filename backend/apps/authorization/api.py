from uuid import UUID

from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.authorization import services
from apps.authorization.policy import SYSTEM
from apps.core.auth import actor_of, command_meta
from apps.core.errors import DomainError


def ok(data, status=200):
    return Response({"data": data, "meta": {}}, status=status)


def body(request) -> dict:
    return request.data if isinstance(request.data, dict) else {}


@api_view(["GET"])
def my_capabilities(request):
    return ok(services.capabilities(actor_of(request)))


@api_view(["GET"])
def roles(request):
    resp = ok(services.list_roles(actor_of(request)))
    resp["Cache-Control"] = "private, no-store"
    return resp


@api_view(["PUT"])
def user_roles(request, user_id: UUID):
    actor = actor_of(request)
    services.authorize(actor, "permissions.manage", SYSTEM)  # 권한·세션 모드를 입력 검증보다 먼저
    data = body(request)
    reason = data.get("reason")
    epoch = data.get("expected_authz_epoch")
    if not isinstance(reason, str) or not reason.strip():
        raise DomainError(fields={"reason": "변경 사유를 입력하세요."})
    if not isinstance(epoch, int) or isinstance(epoch, bool):
        raise DomainError("expected_authz_epoch가 필요합니다.")
    meta = command_meta(request, reason=reason.strip())
    r = services.set_roles(actor, user_id, data, epoch, meta)
    return ok({"resource_id": str(r.resource_id), "version": r.version, "replayed": r.replayed})


urlpatterns = [
    path("me/capabilities", my_capabilities),
    path("roles", roles),
    path("users/<uuid:user_id>/roles", user_roles),
]
