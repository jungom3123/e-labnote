from django.http import JsonResponse

from apps.core.errors import request_id_of

SAFE = {"GET", "HEAD", "OPTIONS"}
# 점검 중에도 로그인·점검 해제는 가능해야 한다
ALLOWED = ("/api/v1/auth/", "/api/v1/operations/maintenance")


class MaintenanceMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method not in SAFE and request.path.startswith("/api/") and not request.path.startswith(ALLOWED):
            from apps.operations.models import MaintenanceState

            if MaintenanceState.is_active():
                return JsonResponse({"error": {"code": "MAINTENANCE", "message": "점검(백업) 중입니다. 입력 내용은 지워지지 않으니 잠시 후 다시 저장하세요.",
                                               "fields": {}, "request_id": request_id_of(request)}}, status=503)
        return self.get_response(request)
