"""빌드한 화면(frontend/dist) 제공과 상태 확인.

화면은 해시 경로(#/notes/…)를 쓰므로 `/`의 index.html과 정적 파일만 내준다.
"""
import mimetypes

from django.conf import settings
from django.core.exceptions import SuspiciousFileOperation
from django.db import connection
from django.http import FileResponse, Http404, HttpResponse, HttpResponseNotAllowed, JsonResponse
from django.utils._os import safe_join

# 화면 문서용 정책. 스크립트는 같은 출처 파일만, 인라인 스타일 속성은 React가 쓰므로 허용한다.
CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
       "connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
mimetypes.add_type("text/javascript", ".js")  # Windows 레지스트리가 다른 형식을 돌려주는 경우가 있다
mimetypes.add_type("text/css", ".css")


def spa(request, path=""):
    if request.method not in ("GET", "HEAD"):
        return HttpResponseNotAllowed(["GET", "HEAD"])
    root = settings.WEB_ROOT
    if path in ("", "index.html"):
        index = root / "index.html"
        if not index.exists():
            return HttpResponse("화면 파일이 없습니다. frontend에서 `npm run build`를 실행하세요.", status=503,
                                content_type="text/plain; charset=utf-8")
        res = FileResponse(open(index, "rb"), content_type="text/html; charset=utf-8")
        res["Cache-Control"] = "no-cache"
        res["Content-Security-Policy"] = CSP
        return res
    try:
        target = safe_join(root, path)
    except SuspiciousFileOperation:
        raise Http404
    from pathlib import Path

    target = Path(target)
    if not target.is_file():
        raise Http404
    res = FileResponse(open(target, "rb"), content_type=mimetypes.guess_type(target.name)[0] or "application/octet-stream")
    # Vite가 파일 이름에 내용 해시를 붙이므로 assets/는 영구 캐시해도 된다
    res["Cache-Control"] = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
    return res


def health(request):
    """감시용. 인증 없이 열리므로 버전과 DB 응답 여부만 알린다."""
    try:
        with connection.cursor() as c:
            c.execute("SELECT 1")
        db = "ok"
    except Exception:  # noqa: BLE001 — 감시 응답은 어떤 DB 오류든 down으로만 알린다
        db = "down"
    status = 200 if db == "ok" else 503
    return JsonResponse({"status": "ok" if db == "ok" else "degraded", "db": db, "version": settings.APP_VERSION}, status=status)
