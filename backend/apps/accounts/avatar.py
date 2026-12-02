"""프로필 사진(T56): 의견·사이드바에 쓰는 작은 원형 그림. 화면 설정이라 감사기록을 남기지 않는다.

그림은 data URL 그대로 사용자 행에 둔다. 브라우저가 줄여서 보내므로 작고, 따로 파일 저장소를 두지 않는다.
"""
import base64
import binascii
import re

from apps.accounts.models import User
from apps.core.contracts import ActorContext
from apps.core.errors import ValidationFailedError

MAX_BYTES = 32 * 1024
_URL = re.compile(r"data:image/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})")
# SVG는 받지 않는다(스크립트를 담을 수 있다). 선언한 형식과 실제 내용이 같아야 한다
_MAGIC = {
    "png": lambda b: b.startswith(b"\x89PNG\r\n\x1a\n"),
    "jpeg": lambda b: b.startswith(b"\xff\xd8\xff"),
    "webp": lambda b: b[:4] == b"RIFF" and b[8:12] == b"WEBP",
}


def _check(image: object) -> str | None:
    if not isinstance(image, str):
        return "그림이어야 해요."
    if len(image) > MAX_BYTES * 4 // 3 + 64:  # 풀기 전에 길이로 먼저 거른다
        return "사진이 너무 커요."
    m = _URL.fullmatch(image)
    if not m:
        return "PNG·JPEG·WebP 그림만 올릴 수 있어요."
    try:
        raw = base64.b64decode(m.group(2), validate=True)
    except binascii.Error:
        return "PNG·JPEG·WebP 그림만 올릴 수 있어요."
    if len(raw) > MAX_BYTES:
        return "사진이 너무 커요."
    if not _MAGIC[m.group(1)](raw):
        return "PNG·JPEG·WebP 그림만 올릴 수 있어요."
    return None


def set_avatar(actor: ActorContext, data: object) -> dict:
    """image가 null이면 사진을 지운다(이름 첫 글자로 돌아감)."""
    image = data.get("image") if isinstance(data, dict) else 0
    if image is not None and (m := _check(image)):
        raise ValidationFailedError(fields={"image": m})
    User.objects.filter(id=actor.user_id).update(avatar=image or "")
    return {"image": image}


def all_avatars() -> dict:
    """사진이 있는 사용자 전원(비활성 포함: 옛 의견 작성자도 사진이 보이게)."""
    return {str(i): a for i, a in User.objects.exclude(avatar="").values_list("id", "avatar")}
