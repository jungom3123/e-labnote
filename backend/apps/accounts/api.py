from django.contrib.auth import logout as django_logout
from django.urls import path
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from apps.accounts import avatar as avatars_
from apps.accounts import home_layout as layout
from apps.accounts import services
from apps.accounts.models import User
from apps.core.auth import CsrfSessionAuthentication, actor_of, command_meta
from apps.core.contracts import CommandMeta, LoginInput
from apps.core.errors import DomainError, request_id_of


def ok(data=None, status=200):
    return Response({"data": data, "meta": {}}, status=status)


def anonymous_meta(request) -> CommandMeta:
    return CommandMeta(request_id=request_id_of(request), idempotency_key="")


def require_csrf(request):
    """로그인 전 요청에도 CSRF를 검사한다(DRF는 비로그인 요청을 건너뜀)."""
    CsrfSessionAuthentication().enforce_csrf(request)


def text(request, name):
    value = request.data.get(name, "") if isinstance(request.data, dict) else ""
    if not isinstance(value, str):
        raise DomainError(fields={name: "문자열이어야 해요."})
    return value


def me_payload(request):
    user = request._request.user  # 로그인 직후에도 갱신된 Django 세션 사용자
    return {
        "id": str(user.id),
        "login_name": user.login_name,
        "display_name": user.display_name,
        "initials": user.initials,
        "mode": request.session.get("mode", "WORKSPACE"),
        "session_expires_at": request.session.get_expiry_date().isoformat(),
        "device_control": False,  # 실제 기기 종류 강제 통제는 없다(O-10)
    }


@api_view(["GET"])
@permission_classes([AllowAny])
@authentication_classes([])
@ensure_csrf_cookie
def csrf(request):
    return Response(status=204)


@api_view(["POST"])
@permission_classes([AllowAny])
@authentication_classes([])
def login(request):
    require_csrf(request)
    login_input = LoginInput(text(request, "login_name"), text(request, "password"), request.META.get("REMOTE_ADDR", ""),
                             text(request, "mode"))
    services.authenticate_user(request._request, login_input, anonymous_meta(request))
    return ok(me_payload(request))


@api_view(["POST"])
def logout(request):
    django_logout(request._request)
    return Response(status=204)


@api_view(["GET"])
def me(request):
    return ok(me_payload(request))


@api_view(["GET", "POST"])
def users(request):
    if request.method == "GET":
        return ok(services.list_users(actor_of(request)))
    meta = command_meta(request)
    result, setup = services.create_user(actor_of(request), text(request, "login_name"), text(request, "display_name"), meta,
                                         text(request, "initials"))
    user = User.objects.get(id=result.resource_id)
    return ok({"id": str(result.resource_id), "initials": user.initials, "replayed": result.replayed, "setup": setup}, status=201)


@api_view(["PATCH"])
def user_detail(request, user_id):
    meta = command_meta(request, reason=text(request, "reason").strip() or None)
    user = services.set_initials(actor_of(request), user_id, text(request, "initials"), meta)
    return ok({"id": str(user.id), "login_name": user.login_name, "display_name": user.display_name, "initials": user.initials,
               "is_active": user.is_active})


@api_view(["POST"])
def deactivate(request, user_id):
    meta = command_meta(request, reason=text(request, "reason").strip() or None)
    if not meta.reason:
        raise DomainError(fields={"reason": "사유를 입력하세요."})
    r = services.deactivate_user(actor_of(request), user_id, meta)
    return ok({"resource_id": str(r.resource_id), "version": r.version, "replayed": r.replayed})


@api_view(["POST"])
@permission_classes([AllowAny])
@authentication_classes([])
def password_reset_request(request):
    require_csrf(request)
    services.request_password_reset(text(request, "login_name"), request.META.get("REMOTE_ADDR", ""), anonymous_meta(request))
    return Response(status=202)


@api_view(["POST"])
def password_reset_link(request, user_id):
    data = services.issue_password_reset_link(actor_of(request), user_id, command_meta(request))
    res = ok(data, status=201)
    res["Cache-Control"] = "no-store"  # 링크는 bearer secret
    return res


@api_view(["POST"])
@permission_classes([AllowAny])
@authentication_classes([])
def password_reset_complete(request):
    require_csrf(request)
    services.complete_password_reset(
        text(request, "uid"), text(request, "token"), text(request, "new_password"), anonymous_meta(request)
    )
    return Response(status=204)


@api_view(["GET", "PUT"])
def home_layout(request):
    if request.method == "GET":
        return ok(layout.get_layout(actor_of(request)))
    return ok(layout.set_layout(actor_of(request), request.data, command_meta(request)))


@api_view(["PUT"])
def my_avatar(request):
    command_meta(request)  # 다른 쓰기와 같이 CSRF·요청 키를 검사한다
    return ok(avatars_.set_avatar(actor_of(request), request.data))


@api_view(["GET"])
def avatars(request):
    return ok(avatars_.all_avatars())


urlpatterns = [
    path("auth/csrf", csrf),
    path("auth/login", login),
    path("auth/logout", logout),
    path("auth/password-reset/request", password_reset_request),
    path("auth/password-reset/complete", password_reset_complete),
    path("me", me),
    path("me/home-layout", home_layout),
    path("me/avatar", my_avatar),
    path("avatars", avatars),
    path("users", users),
    path("users/<uuid:user_id>", user_detail),
    path("users/<uuid:user_id>/deactivate", deactivate),
    path("users/<uuid:user_id>/password-reset-link", password_reset_link),
]
