from rest_framework.authentication import SessionAuthentication

from apps.core.contracts import ActorContext, CommandMeta, SessionMode
from apps.core.errors import CsrfFailedError, DomainError, request_id_of


class CsrfSessionAuthentication(SessionAuthentication):
    """세션 인증. CSRF 실패를 공통 오류 코드로 돌려준다."""

    def enforce_csrf(self, request):
        from rest_framework import exceptions

        try:
            super().enforce_csrf(request)
        except exceptions.PermissionDenied:
            raise CsrfFailedError()


def actor_of(request) -> ActorContext:
    user = request.user
    return ActorContext(
        user_id=user.id,
        session_id=request.session.session_key or "",
        mode=SessionMode(request.session.get("mode", SessionMode.WORKSPACE.value)),
        authz_epoch=user.authz_epoch,
        auth_event_id=None,  # 재인증은 T09
    )


def command_meta(request, reason=None) -> CommandMeta:
    key = request.headers.get("Idempotency-Key", "").strip()
    if not key or len(key) > 200:
        raise DomainError("Idempotency-Key 헤더가 필요합니다.")
    return CommandMeta(request_id=request_id_of(request), idempotency_key=key, reason=reason)
