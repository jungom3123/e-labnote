import copy
import json
import re
from uuid import UUID

from django.db import IntegrityError, transaction

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.catalog.services import creator_of
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef, VersionRef
from apps.core.errors import StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import get_or_404 as _get, text
from apps.notes import body as body_doc
from apps.templates.models import Template, TemplateVersion

FIELD_TYPES = {"text", "number", "date", "select"}
KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,49}$")
MAX_BODY_BYTES = 200_000


def _owner(template: Template):
    return creator_of("template.created", template.id)


def _validate_schema(schema) -> list:
    if not isinstance(schema, list):
        raise ValidationFailedError(fields={"field_schema": "목록이어야 합니다."})
    seen, out = set(), []
    for i, f in enumerate(schema):
        f = f if isinstance(f, dict) else {}
        key, label, ftype = f.get("key"), str(f.get("label") or "").strip(), f.get("type")
        if not isinstance(key, str) or not KEY_RE.match(key) or key in seen:
            raise ValidationFailedError(fields={f"field_schema.{i}.key": "영문 소문자·숫자·밑줄의 고유 키가 필요합니다."})
        if not label or ftype not in FIELD_TYPES:
            raise ValidationFailedError(fields={f"field_schema.{i}": "이름과 형식(text/number/date/select)을 확인하세요."})
        item = {"key": key, "label": label, "type": ftype}
        if ftype == "select":
            options = f.get("options")
            if not isinstance(options, list) or not options:
                raise ValidationFailedError(fields={f"field_schema.{i}.options": "선택지가 필요합니다."})
            item["options"] = [str(o) for o in options]
        seen.add(key)
        out.append(item)
    return out


def _validate_body(body) -> dict:
    if not isinstance(body, dict) or len(json.dumps(body, ensure_ascii=False).encode()) > MAX_BODY_BYTES:
        raise ValidationFailedError(fields={"initial_body": "기본 본문 형식·크기를 확인하세요."})
    try:
        body_doc.validate(body_doc.to_doc(body))  # 새 노트가 이 본문을 그대로 물려받으므로 노트 본문과 같은 검사를 한다
    except ValidationFailedError:
        raise ValidationFailedError(fields={"initial_body": "기본 본문 형식·크기를 확인하세요."}) from None
    return body


def _view(t: Template) -> dict:
    latest = t.versions.order_by("-version_no").first()
    return {"id": str(t.id), "name": t.name, "active": t.active, "is_default": t.is_default,
            "latest_version_no": latest.version_no if latest else None,
            "latest_version_id": str(latest.id) if latest else None}


def create_template(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    authorize(actor, "templates.manage", SYSTEM)  # 새로 만들기는 로그인 전원(T36)
    name = text(data.get("name"), "name", max_len=200)

    def apply():
        t = Template.objects.create(name=name)
        append_event(actor, "template.created", ResourceRef("template", t.id), meta)
        return t.id, 0

    return run_once(actor, "templates.create", "-", meta, {"name": name}, apply).resource_id


def create_template_version(actor: ActorContext, template_id, data: dict, meta: CommandMeta) -> VersionRef:
    t = _get(Template, template_id, "template_id")
    authorize(actor, "templates.manage", SYSTEM, owner_id=_owner(t))
    schema, body = _validate_schema(data.get("field_schema")), _validate_body(data.get("initial_body"))

    def apply():
        locked = Template.objects.select_for_update().get(id=t.id)
        if not locked.active:
            raise StateConflictError("사용 중지된 템플릿입니다.")
        no = (locked.versions.order_by("-version_no").values_list("version_no", flat=True).first() or 0) + 1
        v = TemplateVersion.objects.create(template=locked, version_no=no, field_schema=schema, initial_body=body, created_by_id=actor.user_id)
        append_event(actor, "template.version_created", ResourceRef("template_version", v.id), meta)
        return v.id, no

    r = run_once(actor, "templates.version", str(t.id), meta, {"s": schema, "b": body}, apply)
    return VersionRef(r.resource_id, r.version)


def retire_template(actor: ActorContext, template_id, meta: CommandMeta) -> MutationResult:
    t = _get(Template, template_id, "template_id")
    authorize(actor, "templates.manage", SYSTEM, owner_id=_owner(t))

    def apply():
        locked = Template.objects.select_for_update().get(id=t.id)
        if locked.active:
            locked.active = False
            locked.is_default = False
            locked.save(update_fields=["active", "is_default"])
            append_event(actor, "template.retired", ResourceRef("template", t.id), meta)
        return t.id, 0

    return run_once(actor, "templates.retire", str(t.id), meta, {}, apply)


def set_default_template(actor: ActorContext, template_id, meta: CommandMeta) -> None:
    t = _get(Template, template_id, "template_id")
    authorize(actor, "permissions.manage", SYSTEM)  # 연구실에 기본 템플릿 하나 — Manager만(T36)
    try:
        with transaction.atomic():
            locked = Template.objects.select_for_update().get(id=t.id)
            if not locked.active:  # 잠근 뒤에 확인한다(그 사이 사용 중지될 수 있다)
                raise StateConflictError("사용 중지된 템플릿은 기본으로 지정할 수 없습니다.")
            Template.objects.filter(is_default=True).update(is_default=False)
            Template.objects.filter(id=t.id).update(is_default=True)
            append_event(actor, "template.default_set", ResourceRef("template", t.id), meta)
    except IntegrityError:  # 두 Manager가 동시에 지정하면 연구실 유일 제약이 막는다 — 500이 아니라 409
        raise StateConflictError("다른 사용자가 동시에 기본 템플릿을 바꿨습니다. 다시 시도하세요.")


def list_templates(actor: ActorContext) -> list:
    authorize(actor, "catalog.read", SYSTEM)
    return [_view(t) for t in Template.objects.order_by("name")]


def default_template(actor: ActorContext):
    authorize(actor, "catalog.read", SYSTEM)
    t = Template.objects.filter(is_default=True, active=True).first()
    return _view(t) if t else None


def version_for_new_note(actor: ActorContext, version_id) -> dict:
    """새 노트에 쓸 템플릿 버전의 사본. 사용 중지된 템플릿은 새로 선택할 수 없다."""
    v = _get(TemplateVersion, version_id, "template_version_id")
    authorize(actor, "catalog.read", SYSTEM)
    if not v.template.active:
        raise StateConflictError("사용 중지된 템플릿은 새 보고서에 선택할 수 없습니다.")
    return {"id": str(v.id), "template_id": str(v.template_id), "version_no": v.version_no,
            "schema_version": v.schema_version,
            "field_schema": copy.deepcopy(v.field_schema), "initial_body": copy.deepcopy(v.initial_body)}
