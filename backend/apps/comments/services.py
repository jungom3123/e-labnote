"""의견·의견 이력 (FR-012). 수정은 새 수정본, 철회는 표시만 — 원문은 지우지 않는다."""
from uuid import UUID

from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.comments.contracts import CommentInput
from apps.comments.models import Comment, CommentRevision
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import get_or_404
from apps.notes.models import Note, NoteRevision
from apps.notes.services import _can, _project_ref, can_view_note, can_view_revision

MAX_TEXT = 5000


def _text(text) -> str:
    t = str(text or "").strip()
    if not t or len(t) > MAX_TEXT:
        raise ValidationFailedError(fields={"text": f"의견을 {MAX_TEXT}자 이내로 입력하세요."})
    return t


def _can_see(actor, note: Note) -> bool:
    """제출된 적 없는 노트의 의견은 초안 소유자(작성자·담당자)만 본다."""
    if note.latest_submitted_revision_id is None:
        return _can(actor, "notes.draft.read", note, (note.responsible_user_id, note.author_user_id))
    return can_view_note(actor, note)


def _visible_note(actor, note_id) -> Note:
    note = Note.objects.filter(id=note_id).select_related("project").first()
    if note is None or not _can_see(actor, note):
        raise NotFoundError()
    return note


def add_comment(actor: ActorContext, note_id, data: CommentInput, meta: CommandMeta) -> UUID:
    note = _visible_note(actor, note_id)
    authorize(actor, "comments.write", _project_ref(note))
    if note.project_id and note.project.status == "ARCHIVED":
        raise StateConflictError("보관된 프로젝트에는 의견을 쓸 수 없습니다.")
    text = _text(data.text)
    target = None
    if data.target_revision_id:
        target = NoteRevision.objects.filter(id=data.target_revision_id, note=note).first()
        if target is None or not can_view_revision(actor, target):
            raise ValidationFailedError(fields={"target_revision_id": "이 보고서의 열람 가능한 버전을 선택하세요."})

    def apply():
        c = Comment.objects.create(note=note, target_revision=target, author_id=actor.user_id)
        CommentRevision.objects.create(comment=c, version_no=1, text=text, actor_id=actor.user_id)
        append_event(actor, "comment.created", ResourceRef("comment", c.id), meta)
        return c.id, 1

    return run_once(actor, "comments.create", str(note.id), meta, {"t": text, "r": str(target and target.id)}, apply).resource_id


def _own_comment(actor, comment_id) -> Comment:
    c = Comment.objects.filter(id=comment_id).select_related("note").first()
    if c is None or not _can_see(actor, c.note):
        raise NotFoundError()
    if c.author_id != actor.user_id:
        raise PermissionDeniedError("본인 의견만 바꿀 수 있습니다.")
    if c.withdrawn_at:
        raise StateConflictError("철회된 의견입니다.")
    return c


def revise_comment(actor: ActorContext, comment_id, text, expected_version: int, meta: CommandMeta) -> MutationResult:
    c = _own_comment(actor, comment_id)
    text = _text(text)

    def apply():
        locked = Comment.objects.select_for_update().get(id=c.id)
        if locked.latest_version != expected_version or locked.withdrawn_at:
            raise StateConflictError("의견이 그 사이 바뀌었습니다.")
        new = expected_version + 1
        if Comment.objects.filter(id=c.id, latest_version=expected_version).update(latest_version=new) != 1:
            raise StateConflictError("의견이 그 사이 바뀌었습니다.")
        CommentRevision.objects.create(comment=locked, version_no=new, text=text, actor_id=actor.user_id)
        append_event(actor, "comment.revised", ResourceRef("comment", c.id), meta, after_ref=f"version:{new}")
        return c.id, new

    return run_once(actor, "comments.revise", str(c.id), meta, {"t": text, "v": expected_version}, apply)


def withdraw_comment(actor: ActorContext, comment_id, meta: CommandMeta) -> None:
    c = _own_comment(actor, comment_id)
    if Comment.objects.filter(id=c.id, withdrawn_at=None).update(withdrawn_at=timezone.now()):
        append_event(actor, "comment.withdrawn", ResourceRef("comment", c.id), meta)


def list_comments(actor: ActorContext, note_id) -> list:
    from apps.accounts.models import User

    note = _visible_note(actor, note_id)
    out = []
    for c in note.comments.select_related("target_revision").order_by("created_at"):
        latest = c.revisions.order_by("-version_no").first()
        author = User.objects.filter(id=c.author_id).values_list("display_name", flat=True).first()
        out.append({
            "id": str(c.id), "author_id": str(c.author_id), "author_name": author, "created_at": c.created_at.isoformat(),
            "target_revision_id": str(c.target_revision_id) if c.target_revision_id else None,
            "target_revision_no": c.target_revision.revision_no if c.target_revision else None,
            "version": c.latest_version, "edited": c.latest_version > 1,
            "withdrawn": c.withdrawn_at is not None,
            "text": None if c.withdrawn_at else latest.text,  # 철회 후 본문 대신 표시만, 원문은 이력에서
        })
    return out


def comment_history(actor: ActorContext, comment_id) -> list:
    c = get_or_404(Comment, comment_id, "comment_id")
    if not _can_see(actor, c.note):
        raise NotFoundError()
    return [{"version": r.version_no, "text": r.text, "actor_id": str(r.actor_id), "at": r.at.isoformat()}
            for r in c.revisions.order_by("version_no")]
