"""공통 오류 형태: {"error": {code, message, fields, request_id}} (API 문서 §1)."""
import uuid

from django.http import JsonResponse
from rest_framework import exceptions



class DomainError(Exception):
    status = 400
    code = "INVALID_REQUEST"
    message = "요청을 처리할 수 없습니다."

    def __init__(self, message=None, fields=None):
        super().__init__(message or self.message)
        self.message = message or self.message
        self.fields = fields or {}


class AuthenticationFailedError(DomainError):
    status, code, message = 403, "AUTHENTICATION_FAILED", "로그인 정보를 확인하세요."


class PermissionDeniedError(DomainError):
    status, code, message = 403, "PERMISSION_DENIED", "권한이 없습니다."


class ReauthRequiredError(DomainError):
    status, code, message = 403, "REAUTH_REQUIRED", "서명하려면 5분 안에 암호를 다시 확인해야 합니다."


class CsrfFailedError(DomainError):
    status, code, message = 403, "CSRF_FAILED", "보안 토큰이 유효하지 않습니다. 화면을 새로 고치세요."


class NotFoundError(DomainError):
    status, code, message = 404, "RESOURCE_NOT_FOUND", "대상을 찾을 수 없습니다."


class IdempotencyMismatchError(DomainError):
    status, code, message = 409, "IDEMPOTENCY_MISMATCH", "같은 요청키에 다른 내용이 전송되었습니다."


class StateConflictError(DomainError):
    status, code, message = 409, "STATE_CONFLICT", "다른 변경이 먼저 저장되었습니다. 새로 불러온 뒤 다시 시도하세요."


class InvalidTokenError(DomainError):
    status, code, message = 400, "INVALID_TOKEN", "링크가 만료되었거나 이미 사용되었습니다."


class ValidationFailedError(DomainError):
    status, code, message = 422, "VALIDATION_FAILED", "입력 내용을 확인하세요."


class RateLimitedError(DomainError):
    status, code, message = 429, "RATE_LIMITED", "잠시 후 다시 시도하세요."


def request_id_of(request):
    return getattr(request, "META", {}).get("HTTP_X_REQUEST_ID") or str(uuid.uuid4())


def _body(code, message, request, fields=None):
    return {"error": {"code": code, "message": message, "fields": fields or {}, "request_id": request_id_of(request)}}


_DRF_CODES = {
    exceptions.NotAuthenticated: (403, "AUTHENTICATION_REQUIRED", "로그인이 필요합니다."),
    exceptions.AuthenticationFailed: (403, "AUTHENTICATION_REQUIRED", "로그인이 필요합니다."),
    exceptions.PermissionDenied: (403, "PERMISSION_DENIED", "권한이 없습니다."),
    exceptions.NotFound: (404, "RESOURCE_NOT_FOUND", "대상을 찾을 수 없습니다."),
    exceptions.ParseError: (400, "INVALID_REQUEST", "요청 형식이 올바르지 않습니다."),
    exceptions.ValidationError: (400, "INVALID_REQUEST", "요청 형식이 올바르지 않습니다."),
    exceptions.UnsupportedMediaType: (415, "UNSUPPORTED_MEDIA_TYPE", "지원하지 않는 형식입니다."),
    exceptions.MethodNotAllowed: (405, "INVALID_REQUEST", "허용되지 않는 요청입니다."),
}


def exception_handler(exc, context):
    from rest_framework.response import Response
    from rest_framework.views import exception_handler as drf_handler

    request = context.get("request")
    if isinstance(exc, DomainError):
        return Response(_body(exc.code, exc.message, request, exc.fields), status=exc.status)
    for cls, (status, code, message) in _DRF_CODES.items():
        if isinstance(exc, cls):
            fields = exc.detail if isinstance(exc, exceptions.ValidationError) and isinstance(exc.detail, dict) else None
            return Response(_body(code, message, request, fields), status=status)
    # 그 밖의 예외는 DRF 기본 처리 후 내부 정보 없이 반환
    res = drf_handler(exc, context)
    if res is not None:
        res.data = _body("INVALID_REQUEST", "요청을 처리할 수 없습니다.", request)
    return res


def csrf_failure(request, reason=""):
    return JsonResponse(_body(CsrfFailedError.code, CsrfFailedError.message, request), status=403)
