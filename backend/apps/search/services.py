"""권한 기반 검색 (FR-014). 결과·전체 개수·자동완성 모두 같은 현재 권한 필터를 거친다. 벡터 DB 없음."""
from django.db.models import Case, IntegerField, Q, Value, When

from apps.authorization.services import allowed_scope
from apps.core.contracts import ActorContext
from apps.core.errors import ValidationFailedError
from apps.core.validation import date_or_none
from apps.search.contracts import SearchPage, SearchQuery
from apps.search.models import SearchDocument

STATES = {"DRAFT", "SUBMITTED", "RETURNED", "FINALIZED"}
MAX_LIMIT = 100


def visible_documents(actor: ActorContext):
    me = actor.user_id
    read = allowed_scope(actor, "notes.read")
    drafts = allowed_scope(actor, "notes.draft.read")
    assets = allowed_scope(actor, "assets.read").any_ids
    mine = Q(author_id=me) | Q(responsible_id=me)
    own_scope = Q(project_id__in=drafts.self_ids | drafts.any_ids) & mine
    return SearchDocument.objects.filter(
        (Q(kind="NOTE") if read.system else Q(kind="NOTE", project_id__in=read.any_ids))
        | Q(kind="NOTE") & own_scope
        | Q(kind="DRAFT", project_id__in=drafts.any_ids)
        | Q(kind="DRAFT") & own_scope
        | Q(kind="ASSET", collection_id__in=assets)
    )


def _snippet(text: str, q: str, width: int = 60) -> str:
    if not q:
        return text[:width * 2]
    i = text.lower().find(q.lower())
    if i < 0:
        return text[:width * 2]
    start = max(0, i - width)
    return ("…" if start else "") + text[start:i + len(q) + width] + ("…" if i + len(q) + width < len(text) else "")


def search_records(actor: ActorContext, query: SearchQuery) -> SearchPage:
    q = (query.q or "").strip()
    if len(q) > 200:
        raise ValidationFailedError(fields={"q": "검색어가 너무 깁니다."})
    qs = visible_documents(actor)
    if not query.include_history:
        qs = qs.filter(is_latest=True)
    if query.project_id:
        qs = qs.filter(project_id=query.project_id)
    if query.author_id:
        qs = qs.filter(author_id=query.author_id)
    if query.state:
        if query.state not in STATES:
            raise ValidationFailedError(fields={"state": "알 수 없는 상태입니다."})
        qs = qs.filter(state=query.state)
    if query.kind:
        qs = qs.filter(kind=query.kind)
    if query.work_date_from:
        qs = qs.filter(work_date__gte=date_or_none(query.work_date_from, "work_date_from"))
    if query.work_date_to:
        qs = qs.filter(work_date__lte=date_or_none(query.work_date_to, "work_date_to"))
    if q:
        exact = Q(codes__contains=f" {q} ")
        qs = qs.filter(exact | Q(codes__icontains=q) | Q(title__icontains=q) | Q(body_text__icontains=q)).annotate(
            rank=Case(
                When(exact, then=Value(0)),
                When(codes__icontains=q, then=Value(1)),
                When(title__icontains=q, then=Value(2)),
                default=Value(3), output_field=IntegerField(),
            )
        )
    else:
        qs = qs.annotate(rank=Value(3, output_field=IntegerField()))
    total = qs.count()
    offset = int(query.cursor) if query.cursor and query.cursor.isdigit() else 0
    limit = max(1, min(query.limit, MAX_LIMIT))
    rows = list(qs.order_by("rank", "-work_date", "-updated_at", "id")[offset:offset + limit])
    items = [{
        "kind": d.kind, "id": str(d.id), "note_id": str(d.note_id) if d.note_id else None,
        "asset_version_id": str(d.asset_version_id) if d.asset_version_id else None,
        "display_number": d.display_number, "revision_no": d.revision_no, "is_latest": d.is_latest, "state": d.state,
        "title": d.title, "snippet": _snippet(d.body_text, q), "work_date": d.work_date.isoformat() if d.work_date else None,
        "match": {0: "CODE", 1: "PARTIAL_CODE", 2: "TITLE", 3: "TEXT"}[d.rank],
    } for d in rows]
    return SearchPage(items, str(offset + limit) if offset + limit < total else None, total)


def suggest(actor: ActorContext, q: str) -> list:
    q = (q or "").strip()
    if len(q) < 1:
        return []
    qs = visible_documents(actor).filter(is_latest=True).filter(Q(codes__icontains=q) | Q(title__icontains=q))[:10]
    return [{"label": f"{d.display_number} · {d.title}" if d.display_number else d.title, "note_id": str(d.note_id) if d.note_id else None}
            for d in qs]
