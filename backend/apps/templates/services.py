import copy
import json
import re
from uuid import UUID

from django.db import transaction

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.catalog.models import Collection
from apps.catalog.services import _coll_target, creator_of
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef, VersionRef
from apps.core.errors import StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import get_or_404 as _get, text
from apps.templates.models import Template, TemplateVersion

FIELD_TYPES = {"text", "number", "date", "select"}
KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,49}$")
MAX_BODY_BYTES = 200_000


def _coll_ref(template: Template) -> ResourceRef:
    return _coll_target(template.collection)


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
    return body


def _view(t: Template) -> dict:
    latest = t.versions.order_by("-version_no").first()
    return {"id": str(t.id), "name": t.name, "active": t.active, "is_default": t.is_default,
            "latest_version_no": latest.version_no if latest else None,
            "latest_version_id": str(latest.id) if latest else None}


def create_template(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    coll = _get(Collection, data.get("collection_id"), "collection_id")
    authorize(actor, "templates.manage", _coll_target(coll))
    name = text(data.get("name"), "name", max_len=200)

    def apply():
        t = Template.objects.create(collection=coll, name=name)
        append_event(actor, "template.created", ResourceRef("template", t.id), meta)
        return t.id, 0

    return run_once(actor, "templates.create", str(coll.id), meta, {"name": name}, apply).resource_id


def create_template_version(actor: ActorContext, template_id, data: dict, meta: CommandMeta) -> VersionRef:
    t = _get(Template, template_id, "template_id")
    authorize(actor, "templates.manage", _coll_ref(t), owner_id=_owner(t))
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
    authorize(actor, "templates.manage", _coll_ref(t), owner_id=_owner(t))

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
    c = t.collection  # 묶음 전체에 걸리는 설정이므로 묶음 소유자만(PERSONAL 소유자·PROJECT Author·LAB Manager)
    if c.scope == "LAB":
        authorize(actor, "permissions.manage", SYSTEM)
    else:
        authorize(actor, "templates.manage", _coll_ref(t), owner_id=c.owner_user_id)
    if not t.active:
        raise StateConflictError("사용 중지된 템플릿은 기본으로 지정할 수 없습니다.")
    with transaction.atomic():
        Template.objects.filter(collection_id=t.collection_id, is_default=True).update(is_default=False)
        Template.objects.filter(id=t.id).update(is_default=True)
        append_event(actor, "template.default_set", ResourceRef("template", t.id), meta)


def list_templates(actor: ActorContext, collection_id) -> list:
    coll = _get(Collection, collection_id, "collection_id")
    authorize(actor, "catalog.read", ResourceRef("collection", coll.id))
    return [_view(t) for t in coll.templates.order_by("name")]


def default_template(actor: ActorContext, collection_id):
    coll = _get(Collection, collection_id, "collection_id")
    authorize(actor, "catalog.read", ResourceRef("collection", coll.id))
    t = coll.templates.filter(is_default=True, active=True).first()
    return _view(t) if t else None


def version_for_new_note(actor: ActorContext, version_id) -> dict:
    """새 노트에 쓸 템플릿 버전의 사본. 사용 중지된 템플릿은 새로 선택할 수 없다."""
    v = _get(TemplateVersion, version_id, "template_version_id")
    authorize(actor, "catalog.read", _coll_ref(v.template))
    if not v.template.active:
        raise StateConflictError("사용 중지된 템플릿은 새 노트에 선택할 수 없습니다.")
    return {"id": str(v.id), "template_id": str(v.template_id), "version_no": v.version_no,
            "schema_version": v.schema_version,
            "field_schema": copy.deepcopy(v.field_schema), "initial_body": copy.deepcopy(v.initial_body)}
