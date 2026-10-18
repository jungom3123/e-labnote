from django.http import JsonResponse

from apps.authorization.mode_policy import REVIEW_ONLY_WRITE_PATHS, ModeRestrictedError
from apps.core.errors import request_id_of

SAFE = {"GET", "HEAD", "OPTIONS"}


class SessionModeMiddleware:
    """검토 전용 세션의 변경 요청을 경로 허용 목록으로 한 번 더 막는다(서비스 권한 검사와 이중 방어)."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if (request.method not in SAFE and request.path.startswith("/api/")
                and request.session.get("mode") == "REVIEW_ONLY" and not REVIEW_ONLY_WRITE_PATHS.match(request.path)):
            e = ModeRestrictedError()
            return JsonResponse({"error": {"code": e.code, "message": e.message, "fields": {}, "request_id": request_id_of(request)}},
                                status=e.status)
        return self.get_response(request)
