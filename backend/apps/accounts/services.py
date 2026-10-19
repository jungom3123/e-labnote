import datetime as dt
from uuid import UUID

from django.conf import settings
from django.contrib.auth import authenticate, login
from django.contrib.auth.password_validation import validate_password
from django.contrib.auth.tokens import default_token_generator
from django.core.cache import cache
from django.core.exceptions import ValidationError
from django.db import transaction
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode

from apps.accounts.models import User
from apps.audit.services import append_event
from apps.core.auth import actor_of
from apps.core.contracts import ActorContext, CommandMeta, LoginInput, MutationResult, ResourceRef
from apps.core.errors import (
    AuthenticationFailedError, DomainError, ReauthRequiredError, InvalidTokenError, NotFoundError,
    PermissionDeniedError, RateLimitedError, ValidationFailedError,
)
from apps.core.idempotency import run_once


def _user_ref(user_id) -> ResourceRef:
    return ResourceRef("user", user_id)


def _require_user_admin(actor: ActorContext) -> None:
    from apps.authorization.policy import SYSTEM
    from apps.authorization.services import authorize

    authorize(actor, "users.manage", SYSTEM)


def list_users(actor: ActorContext) -> list:
    """사용자·권한 관리 화면용. 사용자 관리자 또는 (프로젝트) 권한 관리자만."""
    from apps.authorization.services import _active_grants

    if not any(k[0] in ("users.manage", "permissions.manage") for k in _active_grants(actor.user_id)):
        raise PermissionDeniedError()
    pending = _pending_reset_requests()
    return [
        {"id": str(u.id), "login_name": u.login_name, "display_name": u.display_name, "is_active": u.is_active,
         "password_set": u.has_usable_password(),
         "reset_requested_at": pending[u.id].isoformat() if u.id in pending else None}
        for u in User.objects.order_by("login_name")
    ]


def _pending_reset_requests() -> dict:
    """로그인 화면에서 재설정을 요청했고 그 뒤로 암호가 바뀌지 않은 사용자 → 요청 시각."""
    from django.db.models import Max

    from apps.audit.models import AuditEvent

    def latest(actions):
        return dict(AuditEvent.objects.filter(action__in=actions, resource_type="user")
                    .values_list("resource_id").annotate(last=Max("at")))

    asked, changed = latest(["auth.password_reset_requested"]), latest(["auth.password_set", "auth.password_changed"])
    return {uid: at for uid, at in asked.items() if uid not in changed or changed[uid] < at}


def authenticate_user(request, login_input: LoginInput, meta: CommandMeta) -> ActorContext:
    """세션을 만들고 ActorContext를 돌려준다. 실패 응답은 계정 존재 여부와 무관하게 같다."""
    limit, window = settings.LOGIN_RATE_LIMIT
    fail_key = f"login-fail:{login_input.login_name.lower()}:{login_input.client_ip}"
    # ponytail: 프로세스 로컬 캐시 카운터. 다중 프로세스 운영 시 공유 캐시(DB/Redis)로 교체.
    if cache.get(fail_key, 0) >= limit:
        raise RateLimitedError()
    user = authenticate(request, login_name=login_input.login_name, password=login_input.password)
    if user is None:
        cache.set(fail_key, cache.get(fail_key, 0) + 1, window)
        raise AuthenticationFailedError()
    cache.delete(fail_key)
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    from apps.authorization.mode_policy import mode_for_login

    # 세션 모드는 로그인 때 서버가 정하고 세션이 끝날 때까지 바뀌지 않는다
    request.session["mode"] = mode_for_login(login_input.mode, request.META.get("HTTP_USER_AGENT", "")).value
    actor = actor_of(request)
    append_event(actor, "auth.login", _user_ref(user.id), meta)
    return actor


REAUTH_WINDOW = dt.timedelta(minutes=5)  # D-09 초기안


def reauthenticate(actor: ActorContext, password: str, meta: CommandMeta) -> UUID:
    """현재 세션 사용자의 암호를 다시 확인하고 서명용 인증 이벤트를 발급한다."""
    from apps.accounts.models import AuthenticationEvent

    limit, window = settings.LOGIN_RATE_LIMIT
    fail_key = f"reauth-fail:{actor.user_id}"
    if cache.get(fail_key, 0) >= limit:
        raise RateLimitedError()
    user = User.objects.filter(id=actor.user_id, is_active=True).first()
    if user is None or not user.check_password(password or ""):
        cache.set(fail_key, cache.get(fail_key, 0) + 1, window)
        raise AuthenticationFailedError()
    cache.delete(fail_key)
    event = AuthenticationEvent.objects.create(user=user, kind="REAUTH", session_key=actor.session_id)
    append_event(actor, "auth.reauthenticated", _user_ref(user.id), meta)
    return event.id


def verify_reauth(actor: ActorContext, auth_event_id) -> UUID:
    """같은 사용자·같은 세션의 5분 이내 재인증만 서명 근거로 인정한다."""
    from django.utils import timezone

    from apps.accounts.models import AuthenticationEvent

    try:
        event = AuthenticationEvent.objects.filter(id=UUID(str(auth_event_id))).first()
    except ValueError:
        event = None
    if (event is None or event.user_id != actor.user_id or event.kind != "REAUTH"
            or event.session_key != actor.session_id or timezone.now() - event.occurred_at > REAUTH_WINDOW):
        raise ReauthRequiredError()
    return event.id


def issue_password_token(user: User) -> dict:
    """초기 설정·재설정 공용 일회용 토큰. 암호가 바뀌면 자동 무효(HMAC에 암호 해시 포함)."""
    return {"uid": urlsafe_base64_encode(force_bytes(user.pk)), "token": default_token_generator.make_token(user)}


def create_user(actor: ActorContext, login_name: str, display_name: str, meta: CommandMeta):
    """초기 계정 발급. 전달 수단은 O-09 결정 전이므로 토큰을 발급한 관리자에게만 돌려준다."""
    _require_user_admin(actor)
    login_name, display_name = login_name.strip(), display_name.strip()
    if not login_name or not display_name:
        raise ValidationFailedError(fields={"login_name": "로그인명과 표시명을 입력하세요."})

    def apply():
        if User.objects.filter(login_name__iexact=login_name).exists():
            raise ValidationFailedError(fields={"login_name": "이미 사용 중인 로그인명입니다."})
        from apps.authorization.services import grant_default_user

        user = User.objects.create_user(login_name, display_name)
        grant_default_user(user)
        append_event(actor, "user.invited", _user_ref(user.id), meta)
        return user.id, 0

    result = run_once(actor, "users.create", login_name.lower(), meta, {"display_name": display_name}, apply)
    user = User.objects.get(id=result.resource_id)
    setup = issue_password_token(user) if user.is_active and not user.has_usable_password() else None
    return result, setup


def issue_password_link(actor: ActorContext, user_id: UUID, meta: CommandMeta) -> dict:
    """관리자가 암호 설정·재설정 링크를 발급한다. 전달은 관리자가 직접 한다(O-09). 토큰은 기록하지 않는다."""
    _require_user_admin(actor)
    user = User.objects.filter(id=user_id).first()
    if user is None:
        raise NotFoundError()
    if not user.is_active:
        raise ValidationFailedError(fields={"user_id": "비활성 사용자에게는 링크를 발급할 수 없습니다."})
    append_event(actor, "user.password_link_issued", _user_ref(user.id), meta)
    return issue_password_token(user)


def change_own_password(request, current_password: str, new_password: str, meta: CommandMeta) -> None:
    """본인 암호 변경. 이 세션은 유지하고 다른 세션은 끊는다."""
    from django.contrib.auth import update_session_auth_hash

    user = request.user
    if not user.check_password(current_password):
        raise ValidationFailedError(fields={"current_password": "현재 암호가 맞지 않습니다."})
    try:
        validate_password(new_password, user)
    except ValidationError as e:
        raise ValidationFailedError(fields={"new_password": " ".join(e.messages)})
    with transaction.atomic():
        user.set_password(new_password)
        user.save(update_fields=["password"])
        append_event(actor_of(request), "auth.password_changed", _user_ref(user.id), meta)
    update_session_auth_hash(request, user)


def deactivate_user(actor: ActorContext, user_id: UUID, meta: CommandMeta) -> MutationResult:
    _require_user_admin(actor)
    if user_id == actor.user_id:
        raise DomainError("본인 계정은 비활성화할 수 없습니다.")

    def apply():
        user = User.objects.select_for_update().filter(id=user_id).first()
        if user is None:
            raise NotFoundError()
        if user.is_active:
            user.is_active = False
            user.authz_epoch += 1  # 다음 요청부터 기존 세션 거부(ModelBackend가 is_active 확인)
            user.save(update_fields=["is_active", "authz_epoch"])
            append_event(actor, "user.deactivated", _user_ref(user.id), meta)
        return user.id, user.authz_epoch

    return run_once(actor, "users.deactivate", str(user_id), meta, {"reason": meta.reason}, apply)


def request_password_reset(login_name: str, meta: CommandMeta) -> None:
    """응답은 항상 같다. 전달 수단(O-09) 결정 전이라 토큰을 만들지 않고 관리자 확인용 기록만 남긴다."""
    user = User.objects.filter(login_name__iexact=login_name.strip(), is_active=True).first()
    if user:
        append_event(None, "auth.password_reset_requested", _user_ref(user.id), meta)


def complete_password_reset(uid: str, token: str, new_password: str, meta: CommandMeta) -> None:
    try:
        user = User.objects.get(pk=force_str(urlsafe_base64_decode(uid)))
    except (User.DoesNotExist, ValueError, TypeError, ValidationError):
        raise InvalidTokenError()
    if not user.is_active or not default_token_generator.check_token(user, token):
        raise InvalidTokenError()
    try:
        validate_password(new_password, user)
    except ValidationError as e:
        raise ValidationFailedError(fields={"new_password": " ".join(e.messages)})
    with transaction.atomic():
        user.set_password(new_password)  # 세션 인증 해시가 바뀌어 기존 세션 모두 무효
        user.save(update_fields=["password"])
        append_event(None, "auth.password_set", _user_ref(user.id), meta)
