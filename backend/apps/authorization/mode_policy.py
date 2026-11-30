"""세션 모드 한도 (FR-017). REVIEW_ONLY는 서버 세션 속성이며 요청 헤더로 바꿀 수 없다.

실제 기기 종류를 강제로 보장하는 통제가 아니다(O-10). 모바일 브라우저 식별은 편의상 기본값일 뿐이다.
"""
import re

from apps.core.contracts import ActorContext, SessionMode
from apps.core.errors import PermissionDeniedError

# 검토 전용 세션에서 허용하는 기능: 열람·검색·검토·의견. 작성·관리·업로드·다운로드·내보내기는 불가.
REVIEW_ONLY_ACTIONS = {"notes.read", "notes.draft.read", "notes.review", "comments.write", "catalog.read", "assets.read", "tickets.read"}

# 미들웨어 2차 방어: 검토 전용 세션에서 허용하는 변경 요청 경로
REVIEW_ONLY_WRITE_PATHS = re.compile(
    r"^/api/v1/("
    r"auth/(login|logout|csrf)"
    r"|reviews/[0-9a-f-]+/decisions"
    r"|(notes|experiments)/[0-9a-f-]+/comments"
    r"|comments/[0-9a-f-]+/(revisions|withdraw)"
    r"|notifications/(([0-9a-f-]+/)?read|clear)"
    r")$"
)
MOBILE_UA = re.compile(r"iPhone|iPad|iPod|Android|Mobile", re.I)


class ModeRestrictedError(PermissionDeniedError):
    """권한 거부의 한 종류 — 거부를 '불가'로 처리하는 곳(허용 동작 계산 등)에서도 같이 잡힌다."""

    status, code, message = 403, "MODE_RESTRICTED", "검토 전용(모바일) 세션에서는 할 수 없는 작업이에요. PC 작업 모드로 다시 로그인하세요."


def enforce_session_mode(actor: ActorContext, action: str) -> None:
    if actor.mode == SessionMode.REVIEW_ONLY and action not in REVIEW_ONLY_ACTIONS:
        raise ModeRestrictedError()


def mode_for_login(requested: str, user_agent: str) -> SessionMode:
    """모바일 식별자이거나 검토 전용을 요청하면 REVIEW_ONLY. 요청으로 권한을 올릴 수는 없다."""
    if requested == SessionMode.REVIEW_ONLY.value or MOBILE_UA.search(user_agent or ""):
        return SessionMode.REVIEW_ONLY
    return SessionMode.WORKSPACE
