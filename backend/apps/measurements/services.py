"""측정 항목 마스터·측정 템플릿 (T28, 명세 docs/design/t28-measurement-items-spec.md)."""
from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import Q

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef, VersionRef
from apps.core.errors import StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import get_or_404 as _get, item_key, norm_key, text
from apps.measurements.models import MeasurementItem, MeasurementTemplate, MeasurementTemplateVersion

KINDS = ("NUMBER", "GRADE", "TEXT")


def _iso(dt) -> str:
    return dt.isoformat().replace("+00:00", "Z")


def _item_view(i: MeasurementItem) -> dict:
    return {"id": str(i.id), "name": i.name, "key": i.key, "unit": i.unit, "kind": i.kind,
            "grade_options": i.grade_options, "active": i.active,
            "created_by": str(i.created_by_id) if i.created_by_id else None, "created_at": _iso(i.created_at)}


def _dup_error(existing: MeasurementItem):
    return ValidationFailedError(fields={"name": f"같은 이름과 단위의 항목이 이미 있습니다: {existing.name} ({existing.unit or '단위 없음'})"})


def _item_key(name, unit) -> str:
    """NFKC가 문자열을 늘릴 수 있어(예: ㈜ → (주)) 이름키 200·단위키 100자 안이어야 열 길이(320)에 들어간다."""
    if len(norm_key(name)) > 200:
        raise ValidationFailedError(fields={"name": "값을 확인하세요."})
    if len(norm_key(unit)) > 100:
        raise ValidationFailedError(fields={"unit": "값을 확인하세요."})
    return item_key(name, unit)


def _check_unit(kind, raw) -> str:
    unit = text(raw, "unit", required=False, max_len=30)
    if kind == "NUMBER" and not unit:
        raise ValidationFailedError(fields={"unit": "숫자 항목에는 단위가 필요합니다."})
    return unit


def _check_grades(kind, raw) -> list:
    raw = [] if raw is None else raw
    if kind != "GRADE":
        if raw:
            raise ValidationFailedError(fields={"grade_options": "숫자 항목에는 등급 선택지를 넣지 않습니다." if kind == "NUMBER" else "글자 항목에는 등급 선택지를 넣지 않습니다."})
        return []
    good = (isinstance(raw, list) and len(raw) >= 2 and all(isinstance(g, str) and 1 <= len(g.strip()) <= 50 for g in raw)
            and len({g.strip() for g in raw}) == len(raw))
    if not good:
        raise ValidationFailedError(fields={"grade_options": "등급 선택지를 2개 이상 입력하세요."})
    return [g.strip() for g in raw]


def list_items(actor: ActorContext, q: str = "", include_inactive: bool = False) -> list:
    authorize(actor, "catalog.read", SYSTEM)
    qs = MeasurementItem.objects.all()
    if not include_inactive:
        qs = qs.filter(active=True)
    q = (q or "").strip()
    if q:
        qs = qs.filter(Q(key__startswith=norm_key(q)) | Q(name__icontains=q))
    return [_item_view(i) for i in qs.order_by("name")]


def create_item(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    authorize(actor, "measurements.manage", SYSTEM)
    name = text(data.get("name"), "name", max_len=200)
    kind = data.get("kind")
    if kind not in KINDS:
        raise ValidationFailedError(fields={"kind": "NUMBER, GRADE 또는 TEXT여야 합니다."})
    unit, grades = _check_unit(kind, data.get("unit")), _check_grades(kind, data.get("grade_options"))
    key = _item_key(name, unit)

    def apply():  # 중복 판정은 run_once 안에서: 같은 요청키 재전송은 422가 아니라 재생이어야 한다
        dup = MeasurementItem.objects.filter(key=key).first()
        if dup:
            raise _dup_error(dup)
        try:
            with transaction.atomic():
                i = MeasurementItem.objects.create(name=name, unit=unit, kind=kind, grade_options=grades, created_by_id=actor.user_id)
        except IntegrityError:
            raise _dup_error(MeasurementItem.objects.get(key=key))
        append_event(actor, "measurement_item.created", ResourceRef("measurement_item", i.id), meta)
        return i.id, 0

    payload = {"name": name, "unit": unit, "kind": kind, "grade_options": grades}
    return run_once(actor, "measurement_items.create", norm_key(name), meta, payload, apply).resource_id


def update_item(actor: ActorContext, item_id, data: dict, meta: CommandMeta) -> MutationResult:
    item = _get(MeasurementItem, item_id, "item_id")
    authorize(actor, "measurements.manage", SYSTEM, owner_id=item.created_by_id)
    if "kind" in data:
        raise ValidationFailedError(fields={"kind": "종류는 바꿀 수 없습니다."})
    if not data or set(data) - {"name", "unit", "grade_options", "active"}:
        raise ValidationFailedError(fields={"body": "바꿀 필드가 없습니다."})
    patch = {}
    if "name" in data:
        patch["name"] = text(data["name"], "name", max_len=200)
    if "unit" in data:
        patch["unit"] = _check_unit(item.kind, data["unit"])
    if "name" in patch or "unit" in patch:  # 이름·단위 중 하나라도 바뀌면 (이름, 단위) 중복을 다시 본다
        dup = MeasurementItem.objects.filter(key=_item_key(patch.get("name", item.name), patch.get("unit", item.unit))).exclude(id=item.id).first()
        if dup:
            raise _dup_error(dup)
    if "grade_options" in data:
        patch["grade_options"] = _check_grades(item.kind, data["grade_options"])
    if "active" in data:
        if not isinstance(data["active"], bool):
            raise ValidationFailedError(fields={"active": "true 또는 false여야 합니다."})
        patch["active"] = data["active"]

    def apply():
        locked = MeasurementItem.objects.select_for_update().get(id=item.id)
        diff = {k: (getattr(locked, k), v) for k, v in patch.items() if getattr(locked, k) != v}
        for k, v in patch.items():
            setattr(locked, k, v)
        try:
            with transaction.atomic():
                locked.save()
        except IntegrityError:
            raise _dup_error(MeasurementItem.objects.get(key=item_key(locked.name, locked.unit)))
        append_event(actor, "measurement_item.updated", ResourceRef("measurement_item", item.id), meta, before_ref="; ".join(f"{k}={b}" for k, (b, _) in diff.items())[:500],
                     after_ref="; ".join(f"{k}={a}" for k, (_, a) in diff.items())[:500])
        return item.id, 0

    return run_once(actor, "measurement_items.update", str(item.id), meta, patch, apply)


# ---- 측정 템플릿 ----

def create_template(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    authorize(actor, "measurements.manage", SYSTEM)
    name = text(data.get("name"), "name", max_len=200)

    def apply():
        t = MeasurementTemplate.objects.create(name=name, created_by_id=actor.user_id)
        append_event(actor, "measurement_template.created", ResourceRef("measurement_template", t.id), meta)
        return t.id, 0

    return run_once(actor, "measurement_templates.create", name, meta, {"name": name}, apply).resource_id


def _validate_item_ids(raw) -> list:
    bad = ValidationFailedError(fields={"item_ids": "존재하지 않는 항목이 있습니다."})
    if not isinstance(raw, list) or not raw:
        raise ValidationFailedError(fields={"item_ids": "항목을 하나 이상 고르세요."})
    ids = []
    for v in raw:
        try:
            ids.append(str(UUID(str(v))))
        except ValueError:
            raise bad
    if len(set(ids)) != len(ids):
        raise ValidationFailedError(fields={"item_ids": "같은 항목이 두 번 들어 있습니다."})
    found = list(MeasurementItem.objects.filter(id__in=ids))
    if len(found) != len(ids):
        raise bad
    if not all(i.active for i in found):
        raise ValidationFailedError(fields={"item_ids": "사용 중지된 항목은 넣을 수 없습니다."})
    return ids


def create_template_version(actor: ActorContext, template_id, data: dict, meta: CommandMeta) -> VersionRef:
    t = _get(MeasurementTemplate, template_id, "template_id")
    authorize(actor, "measurements.manage", SYSTEM, owner_id=t.created_by_id)
    ids = _validate_item_ids(data.get("item_ids"))

    def apply():
        locked = MeasurementTemplate.objects.select_for_update().get(id=t.id)
        if not locked.active:
            raise StateConflictError("사용 중지된 측정 템플릿입니다.")
        no = (locked.versions.order_by("-version_no").values_list("version_no", flat=True).first() or 0) + 1
        v = MeasurementTemplateVersion.objects.create(template=locked, version_no=no, item_ids=ids, created_by_id=actor.user_id)
        append_event(actor, "measurement_template.version_created", ResourceRef("measurement_template_version", v.id), meta)
        return v.id, no

    r = run_once(actor, "measurement_templates.version", str(t.id), meta, {"items": ids}, apply)
    return VersionRef(r.resource_id, r.version)


def retire_template(actor: ActorContext, template_id, meta: CommandMeta) -> MutationResult:
    t = _get(MeasurementTemplate, template_id, "template_id")
    authorize(actor, "measurements.manage", SYSTEM, owner_id=t.created_by_id)

    def apply():
        locked = MeasurementTemplate.objects.select_for_update().get(id=t.id)
        if locked.active:
            locked.active = False
            locked.save(update_fields=["active"])
            append_event(actor, "measurement_template.retired", ResourceRef("measurement_template", t.id), meta)
        return t.id, 0

    return run_once(actor, "measurement_templates.retire", str(t.id), meta, {}, apply)


def list_templates(actor: ActorContext, include_inactive: bool = False) -> list:
    authorize(actor, "catalog.read", SYSTEM)
    qs = MeasurementTemplate.objects.all()
    if not include_inactive:
        qs = qs.filter(active=True)
    latest_of = {}
    for v in MeasurementTemplateVersion.objects.order_by("-version_no"):  # 한 번에 읽고 템플릿별 첫 행(최신)만 쓴다
        latest_of.setdefault(v.template_id, v)
    out = []
    for t in qs.order_by("name"):
        latest = latest_of.get(t.id)
        out.append({"id": str(t.id), "name": t.name, "active": t.active, "created_by": str(t.created_by_id),
                    "latest_version_no": latest.version_no if latest else None,
                    "latest_version_id": str(latest.id) if latest else None})
    return out


def get_template(actor: ActorContext, template_id) -> dict:
    authorize(actor, "catalog.read", SYSTEM)
    t = _get(MeasurementTemplate, template_id, "template_id")
    versions = list(t.versions.order_by("version_no"))
    items = {str(i.id): i for i in MeasurementItem.objects.filter(id__in={x for v in versions for x in v.item_ids})}
    return {"id": str(t.id), "name": t.name, "active": t.active, "created_by": str(t.created_by_id),
            "created_at": _iso(t.created_at),
            "versions": [
                {"id": str(v.id), "version_no": v.version_no, "created_by": str(v.created_by_id), "created_at": _iso(v.created_at),
                 "items": [_item_view(items[x]) if x in items else {"id": x, "name": "(삭제된 항목)"} for x in v.item_ids]}
                for v in versions]}
