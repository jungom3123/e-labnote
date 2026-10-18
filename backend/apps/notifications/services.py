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


def list_notifications(actor: ActorContext) -> list:
    from apps.notes.models import NoteRevision
    from apps.notes.services import can_view_revision

    out = []
    for n in Notification.objects.filter(recipient_id=actor.user_id).order_by("-created_at")[:100]:
        rev = NoteRevision.objects.filter(id=n.target_id).select_related("note").first()
        accessible = rev is not None and can_view_revision(actor, rev)
        out.append({
            "id": str(n.id), "kind": n.kind, "created_at": n.created_at.isoformat(), "read": n.read_at is not None,
            "accessible": accessible,
            # 접근권한이 사라진 노트는 제목·번호를 보여주지 않는다
            "title": rev.snapshot_json.get("title") if accessible else None,
            "display_number": rev.note.display_number if accessible else None,
            "note_id": str(rev.note_id) if accessible else None,
            "revision_no": rev.revision_no if accessible else None,
        })
    return out


def mark_read(actor: ActorContext, notification_id) -> None:
    updated = Notification.objects.filter(id=notification_id, recipient_id=actor.user_id, read_at=None).update(read_at=timezone.now())
    if not updated and not Notification.objects.filter(id=notification_id, recipient_id=actor.user_id).exists():
        raise NotFoundError()
