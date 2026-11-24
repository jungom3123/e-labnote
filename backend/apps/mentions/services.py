"""링크 멘션: 앱 주소 → 대상 해석, 대상의 지금 제목 (FR-035, A-218·A-219, D-89).

볼 수 없는 대상은 해석하지 않고(NotFound), 제목 조회에서는 제목 없이 visible=False로 돌려준다.
"""
import re
from uuid import UUID

from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext
from apps.core.errors import DomainError, NotFoundError, PermissionDeniedError, ValidationFailedError

KINDS = ("ticket", "experiment", "formulation", "note")
MAX_REFS = 200
UUID_RE = r"[0-9a-fA-F-]{36}"
ROUTES = [
    ("ticket", re.compile(r"^#/tickets/([A-Za-z0-9]+-\d+)$")),
    ("experiment", re.compile(rf"^#/experiments/({UUID_RE})$")),
    ("formulation", re.compile(rf"^#/formulations/({UUID_RE})$")),
    ("note", re.compile(rf"^#/(?:reports|notes)/({UUID_RE})(?:/.*)?$")),
]


class NotSubmittedError(DomainError):
    status, code, message = 422, "NOT_SUBMITTED", "제출된 실험만 넣을 수 있어요."


def _route(url: str):
    raw = str(url or "").strip()
    frag = raw[raw.index("#"):] if "#" in raw else ""
    for kind, pattern in ROUTES:
        m = pattern.match(frag)
        if m:
            return kind, m.group(1)
    raise ValidationFailedError(fields={"url": "멘션할 수 있는 주소가 아니에요."})


def _ticket(actor, ref):
    from apps.tickets import services as tickets

    t = tickets.get_ticket(actor, ref)
    if t["deleted"]:
        raise NotFoundError()
    return {"id": t["key"], "label": f'{t["key"]} {t["title"]}', "version_id": None}


def _experiment(actor, ref, *, submitted_only):
    from apps.catalog.experiments import readable

    e = readable(actor, ref)
    if submitted_only and e.status != "SUBMITTED":
        raise NotSubmittedError()
    return {"id": str(e.id), "label": e.title.strip() or e.code, "version_id": None}


def _formulation(actor, ref, *, pin):
    from apps.catalog.models import Formulation

    authorize(actor, "catalog.read", SYSTEM)
    f = Formulation.objects.filter(id=UUID(ref)).first()
    if f is None:
        raise NotFoundError()
    latest = f.versions.order_by("-version_no").values_list("id", flat=True).first() if pin else None
    return {"id": str(f.id), "label": f"{f.code} · {f.name}" if f.name else f.code, "version_id": str(latest) if latest else None}


def _note(actor, ref):
    from apps.notes.models import Note, NoteRevision
    from apps.notes.services import can_view_note

    n = Note.objects.filter(id=UUID(ref)).select_related("draft").first()
    if n is None:
        raise NotFoundError()
    rev = NoteRevision.objects.filter(id=n.latest_submitted_revision_id).first() if n.latest_submitted_revision_id else None
    if rev and can_view_note(actor, n):
        title = (rev.snapshot_json or {}).get("title") or ""
    elif actor.user_id in (n.author_user_id, n.responsible_user_id) and hasattr(n, "draft"):
        title = n.draft.title
    else:
        raise NotFoundError()
    return {"id": str(n.id), "label": title.strip() or n.display_number, "version_id": None}


def _lookup(actor, kind, ref, *, pin=False, submitted_only=False):
    if kind == "ticket":
        return _ticket(actor, ref)
    if kind == "experiment":
        return _experiment(actor, ref, submitted_only=submitted_only)
    if kind == "formulation":
        return _formulation(actor, ref, pin=pin)
    return _note(actor, ref)


def formulation_location(actor: ActorContext, formulation_id) -> dict:
    """배합 주소(`#/formulations/{id}`)를 열 때 고를 프로젝트·배합표."""
    from apps.catalog.models import Formulation

    authorize(actor, "catalog.read", SYSTEM)
    f = Formulation.objects.filter(id=formulation_id).select_related("table").first()
    if f is None:
        raise NotFoundError()
    return {"project_id": str(f.table.project_id) if f.table else None, "table_id": str(f.table_id) if f.table_id else None}


def resolve(actor: ActorContext, url: str) -> dict:
    """붙여 넣은 주소를 멘션 노드 속성으로 바꾼다. 실험은 제출된 것만(A-85), 배합은 지금 최신 버전으로 고정(A-219)."""
    kind, ref = _route(url)
    try:
        return {"kind": kind, **_lookup(actor, kind, ref, pin=True, submitted_only=True)}
    except PermissionDeniedError:
        raise NotFoundError()


def labels(actor: ActorContext, refs: list) -> dict:
    """`kind:id` 목록 → 지금 제목. 볼 수 없거나 없어진 대상은 제목 없이 visible=False(A-218)."""
    if len(refs) > MAX_REFS:
        raise ValidationFailedError(fields={"refs": f"한 번에 {MAX_REFS}개까지 물을 수 있어요."})
    out = {}
    for item in refs:
        kind, _, ref = str(item).partition(":")
        if kind not in KINDS or not ref:
            raise ValidationFailedError(fields={"refs": "멘션 형식이 올바르지 않아요."})
        try:
            got = _lookup(actor, kind, ref)
            out[item] = {"visible": True, "label": got["label"]}
        except (NotFoundError, PermissionDeniedError, ValueError):
            out[item] = {"visible": False, "label": None}
    return out


def with_current_labels(actor: ActorContext, body):
    """본문 사본의 멘션 label을 지금 제목으로 바꾼다. 제출본에 '제출 때 제목'으로 남는다(A-218). 볼 수 없는 대상은 그대로 둔다."""
    import copy

    from apps.notes import body as body_doc

    if not body:
        return body
    doc = copy.deepcopy(body)
    refs = sorted({f'{m.get("kind")}:{m.get("id")}' for m in body_doc.mentions(doc)})
    now = labels(actor, refs) if refs else {}
    for m in body_doc.mentions(doc):
        got = now.get(f'{m.get("kind")}:{m.get("id")}')
        if got and got["visible"]:
            m["label"] = got["label"]
    return doc
