import uuid

from django.utils import timezone

from apps.core.contracts import ActorContext
from apps.core.errors import NotFoundError
from apps.notifications.models import Notification


def notify(recipient_id, kind: str, revision_id) -> None:
    """업무 트랜잭션 안에서 호출한다. 같은 알림은 한 번만."""
    Notification.objects.get_or_create(
        dedup_key=f"{kind}:{revision_id}:{recipient_id}",
        defaults={"recipient_id": recipient_id, "kind": kind, "target_type": "note_revision", "target_id": revision_id},
    )


def _state(n: Notification, rev) -> str:
    """검토 요청이 아직 할 일인지(처리 필요), 이미 결정됐는지(처리됨), 더 새 개정본에 밀렸는지(이전 버전)."""
    if n.kind != "REVIEW_REQUESTED":
        return "INFO"
    review = getattr(rev, "review", None)
    if review is None or review.status != "OPEN":
        return "PROCESSED"
    if rev.note.latest_submitted_revision_id != rev.id:
        return "SUPERSEDED"
    return "ACTION_NEEDED"


def list_notifications(actor: ActorContext) -> list:
    """사용자별 알림. 목록마다 대상 권한을 다시 검사하고, 볼 수 없는 기록은 제목·번호 없이 한 묶음으로 둔다."""
    from apps.notes.models import NoteRevision
    from apps.notes.services import can_view_revision

    out = []
    for n in Notification.objects.filter(recipient_id=actor.user_id).order_by("-created_at")[:100]:
        rev = NoteRevision.objects.filter(id=n.target_id).select_related("note", "review").first()
        accessible = rev is not None and can_view_revision(actor, rev)
        out.append({
            "id": str(n.id), "kind": n.kind, "created_at": n.created_at.isoformat(), "read": n.read_at is not None,
            "accessible": accessible,
            # 접근권한이 사라진 노트는 제목·번호·상태를 보여주지 않는다
            "title": rev.snapshot_json.get("title") if accessible else None,
            "display_number": rev.note.display_number if accessible else None,
            "note_id": str(rev.note_id) if accessible else None,
            "revision_no": rev.revision_no if accessible else None,
            "state": _state(n, rev) if accessible else "UNKNOWN",
            "group": str(rev.note_id) if accessible else "restricted",
        })
    return out


def mark_read(actor: ActorContext, notification_id) -> None:
    updated = Notification.objects.filter(id=notification_id, recipient_id=actor.user_id, read_at=None).update(read_at=timezone.now())
    if not updated and not Notification.objects.filter(id=notification_id, recipient_id=actor.user_id).exists():
        raise NotFoundError()


def _uuid(value):
    try:
        return uuid.UUID(str(value))
    except ValueError:
        return None


def mark_read_many(actor: ActorContext, ids) -> int:
    """고른 알림(또는 ids=None이면 전부)을 읽음으로. 본인 알림만 바뀐다."""
    qs = Notification.objects.filter(recipient_id=actor.user_id, read_at=None)
    if ids is not None:
        qs = qs.filter(id__in=[u for u in (_uuid(i) for i in ids[:500]) if u])
    return qs.update(read_at=timezone.now())
