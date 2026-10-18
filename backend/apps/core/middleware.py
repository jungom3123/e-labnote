class NoStoreApiMiddleware:
    """API 응답은 기본적으로 공용·브라우저 캐시에 남기지 않는다(비공개 연구 자료)."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)
        if request.path.startswith("/api/") and not response.has_header("Cache-Control"):
            response["Cache-Control"] = "private, no-store"
        return response
