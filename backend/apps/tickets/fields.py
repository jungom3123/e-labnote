"""관리자가 더하는 티켓 열(FR-036, A-224, D-92). 모든 프로젝트 공통. 종류는 글·숫자·날짜·선택."""
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import NotFoundError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import date_or_none, text, uuid_of
from apps.tickets.models import FIELD_KINDS, TicketField

MAX_NAME = 40
MAX_OPTIONS = 30
MAX_VALUE = 200


def _ref(f: TicketField) -> ResourceRef:
    return ResourceRef("ticket_field", f.id)


def _view(f: TicketField) -> dict:
    return {"id": str(f.id), "name": f.name, "kind": f.kind, "options": f.options}


def _live():
    return TicketField.objects.filter(deleted_at=None)


def _get(field_id) -> TicketField:
    f = _live().filter(id=uuid_of(field_id, "field_id")).first()
    if f is None:
        raise NotFoundError()
    return f


def _name(value, exclude=None) -> str:
    name = text(value, "name", max_len=MAX_NAME)
    same = _live().filter(name__iexact=name)
    if exclude:
        same = same.exclude(id=exclude)
    if same.exists():
        raise ValidationFailedError(fields={"name": "같은 이름의 열이 있어요."})
    return name


def _options(value) -> list:
    if not isinstance(value, list) or not value or len(value) > MAX_OPTIONS:
        raise ValidationFailedError(fields={"options": f"보기를 1~{MAX_OPTIONS}개 입력하세요."})
    out = [text(v, "options", max_len=MAX_NAME) for v in value]
    if len(set(out)) != len(out):
        raise ValidationFailedError(fields={"options": "같은 보기가 두 번 있어요."})
    return out


def list_fields(actor: ActorContext) -> list:
    authorize(actor, "tickets.read", SYSTEM)
    return [_view(f) for f in _live().order_by("rank", "created_at")]


def create_field(actor: ActorContext, data: dict, meta: CommandMeta) -> dict:
    authorize(actor, "tickets.fields", SYSTEM)
    name = _name(data.get("name"))
    kind = data.get("kind")
    if kind not in FIELD_KINDS:
        raise ValidationFailedError(fields={"kind": "글·숫자·날짜·선택 중에서 고르세요."})
    options = _options(data.get("options")) if kind == "SELECT" else []

    def apply():
        end = _live().aggregate(m=Max("rank"))["m"] or 0
        f = TicketField.objects.create(name=name, kind=kind, options=options, rank=end + 1024)
        append_event(actor, "ticket_field.created", _ref(f), meta, after_ref=f"{kind}:{name}")
        return f.id, 0

    with transaction.atomic():
        r = run_once(actor, "tickets.fields.create", "fields", meta, {"n": name, "k": kind, "o": options}, apply)
    return {"id": str(r.resource_id), "replayed": r.replayed}


def update_field(actor: ActorContext, field_id, data: dict, meta: CommandMeta) -> None:
    """이름과 선택 보기만 바꾼다. 종류는 바꾸지 않는다(이미 넣은 값의 뜻이 바뀐다). 보기에서 뺀 값은 티켓에 그대로 남는다."""
    authorize(actor, "tickets.fields", SYSTEM)
    f = _get(field_id)
    if set(data) - {"name", "options"}:
        raise ValidationFailedError(fields={"kind": "열 종류는 바꿀 수 없어요."})
    changes = {}
    if "name" in data:
        changes["name"] = _name(data["name"], exclude=f.id)
    if "options" in data:
        if f.kind != "SELECT":
            raise ValidationFailedError(fields={"options": "선택 열에만 보기가 있어요."})
        changes["options"] = _options(data["options"])

    def apply():
        TicketField.objects.filter(id=f.id).update(**changes)
        append_event(actor, "ticket_field.updated", _ref(f), meta, after_ref=",".join(sorted(changes)))
        return f.id, 0

    with transaction.atomic():
        run_once(actor, "tickets.fields.update", str(f.id), meta, changes, apply)


def delete_field(actor: ActorContext, field_id, meta: CommandMeta) -> None:
    """열을 숨긴다. 티켓에 넣은 값은 지우지 않는다(기록 보존)."""
    authorize(actor, "tickets.fields", SYSTEM)
    f = _get(field_id)
    with transaction.atomic():
        if TicketField.objects.filter(id=f.id, deleted_at=None).update(deleted_at=timezone.now()):
            append_event(actor, "ticket_field.deleted", _ref(f), meta, before_ref=f.name)


def _value(f: TicketField, value, key: str) -> str:
    raw = str(value).strip()
    if f.kind == "TEXT":
        if len(raw) > MAX_VALUE:
            raise ValidationFailedError(fields={key: f"{MAX_VALUE}자 이내로 입력하세요."})
        return raw
    if f.kind == "NUMBER":
        try:
            if not Decimal(raw).is_finite():
                raise InvalidOperation
        except InvalidOperation:
            raise ValidationFailedError(fields={key: "숫자를 입력하세요."})
        return raw
    if f.kind == "DATE":
        return date_or_none(raw, key).isoformat()
    if raw not in f.options:
        raise ValidationFailedError(fields={key: "고를 수 있는 값이 아니에요."})
    return raw


def merged_values(changes, current: dict) -> dict:
    """{열 id: 값}을 지금 값에 합친다. 빈 값은 그 열 값을 지운다. 지운 열이나 없는 열은 거절한다."""
    if not isinstance(changes, dict):
        raise ValidationFailedError(fields={"custom": "열 값 형식이 올바르지 않아요."})
    fields = {str(f.id): f for f in _live().filter(id__in=[uuid_of(k, "custom") for k in changes])}
    out = dict(current or {})
    for k, v in changes.items():
        key = f"custom.{k}"
        f = fields.get(str(uuid_of(k, "custom")))
        if f is None:
            raise ValidationFailedError(fields={key: "없는 열이에요."})
        if v in (None, ""):
            out.pop(str(f.id), None)
        else:
            out[str(f.id)] = _value(f, v, key)
    return out
