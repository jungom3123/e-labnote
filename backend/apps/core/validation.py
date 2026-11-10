"""입력 검증 공통 헬퍼. 코드는 앞뒤 공백 제거·NFC만 정규화한다(앞자리 0·대소문자·하이픈 보존)."""
import datetime as dt
import unicodedata
from decimal import Decimal, InvalidOperation
from uuid import UUID

from apps.core.errors import NotFoundError, ValidationFailedError


def norm_code(value, field="code") -> str:
    code = unicodedata.normalize("NFC", str(value or "")).strip()
    if not code or len(code) > 100:
        raise ValidationFailedError(fields={field: "코드를 입력하세요(100자 이내)."})
    return code


def norm_key(value) -> str:
    """측정 항목 이름의 중복 판정 키. NFKC → 소문자 → 모든 공백 제거(프론트 clientKey와 같은 식). 단위는 item_key가 붙인다."""
    return "".join(unicodedata.normalize("NFKC", str(value or "")).lower().split())


def item_key(name, unit) -> str:
    """측정 항목 식별 키 = 이름키 + U+001F + 단위키(O-26: 단위가 다르면 다른 항목). 공백이 제거된 두 키 사이 구분자라 충돌하지 않는다."""
    return f"{norm_key(name)}{norm_key(unit)}"


def text(value, field, required=True, max_len=300) -> str:
    v = str(value or "").strip()
    if (required and not v) or len(v) > max_len:
        raise ValidationFailedError(fields={field: "값을 확인하세요."})
    return v


def decimal_text(value, field) -> tuple:
    raw = str(value or "").strip()
    try:
        d = Decimal(raw)
        if not d.is_finite():
            raise InvalidOperation
    except InvalidOperation:
        raise ValidationFailedError(fields={field: "숫자를 입력하세요."})
    return raw, d


def date_or_none(value, field):
    if value in (None, ""):
        return None
    if isinstance(value, dt.date):
        return value
    try:
        return dt.date.fromisoformat(str(value))
    except ValueError:
        raise ValidationFailedError(fields={field: "YYYY-MM-DD 형식이어야 합니다."})


def uuid_of(value, field) -> UUID:
    try:
        return UUID(str(value))
    except ValueError:
        raise ValidationFailedError(fields={field: "ID가 올바르지 않습니다."})


def get_or_404(model, pk, field):
    obj = model.objects.filter(id=uuid_of(pk, field)).first()
    if obj is None:
        raise NotFoundError()
    return obj
