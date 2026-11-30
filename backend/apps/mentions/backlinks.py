"""멘션 백링크 댓글(A-220, D-90).

앞 상태와 새 상태의 멘션을 비교해 새로 생긴 대상에는 '멘션했어요', 사라진 대상에는 '멘션을 뺐어요' 댓글을 단다.
앞 댓글은 지우지 않는다(기록을 덮어쓰지 않는다). 배합은 댓글이 없어 달지 않는다(O-108).
"""
from apps.audit.services import append_event
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.notes import body as body_doc

OBJECT = {"experiment": "실험을", "ticket": "티켓을", "note": "보고서를"}
NOUN = {"experiment": "실험", "ticket": "티켓", "note": "보고서"}


def _refs(body) -> set:
    if not body:
        return set()
    return {(m.get("kind"), str(m.get("id"))) for m in body_doc.mentions(body) if m.get("kind") in OBJECT}


def _target(kind: str, ref: str):
    from uuid import UUID

    from apps.catalog.models import Experiment
    from apps.notes.models import Note
    from apps.tickets.models import Ticket

    if kind == "ticket":
        code, _, seq = ref.rpartition("-")
        return Ticket.objects.filter(project__code__iexact=code, seq=int(seq), deleted_at=None).first() if seq.isdigit() else None
    try:
        pk = UUID(ref)
    except ValueError:
        return None
    return (Experiment if kind == "experiment" else Note).objects.filter(id=pk).first()


def post_backlinks(actor: ActorContext, source_kind: str, source_id: str, before, after, meta: CommandMeta) -> None:
    """source(보고서 제출본·티켓 설명)의 멘션이 before → after로 바뀐 만큼 대상에 백링크 댓글을 단다. 자기 자신은 건너뛴다."""
    from apps.comments.models import Comment, CommentRevision

    old, new = _refs(before), _refs(after)
    changes = [(r, f"에서 이 {OBJECT[r[0]]} 멘션했어요.") for r in sorted(new - old)]
    changes += [(r, f"에서 이 {NOUN[r[0]]} 멘션을 뺐어요.") for r in sorted(old - new)]
    for (kind, ref), text in changes:
        if (kind, ref) == (source_kind, source_id):
            continue
        target = _target(kind, ref)
        if target is None:
            continue
        c = Comment.objects.create(author_id=actor.user_id, kind="BACKLINK", source_kind=source_kind, source_id=source_id, **{kind: target})
        CommentRevision.objects.create(comment=c, version_no=1, text=text, actor_id=actor.user_id)
        append_event(actor, "comment.created", ResourceRef("comment", c.id), meta, after_ref=f"backlink:{source_kind}:{source_id}")
