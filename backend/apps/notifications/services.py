import datetime as dt
import uuid

from django.utils import timezone

from apps.core.contracts import ActorContext
from apps.core.errors import NotFoundError, ValidationFailedError
from apps.notifications.models import Notification, NotificationPreference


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

    pref = _pref(actor.user_id)
    qs = Notification.objects.filter(recipient_id=actor.user_id).exclude(kind__in=pref.muted_kinds)
    if pref.hide_read_after_days:
        qs = qs.exclude(read_at__lt=timezone.now() - dt.timedelta(days=pref.hide_read_after_days))
    out = []
    for n in qs.order_by("-created_at")[:100]:
        rev = NoteRevision.objects.filter(id=n.target_id).select_related("note", "review").first()
        accessible = rev is not None and can_view_revision(actor, rev)
        state = _state(n, rev) if accessible else "UNKNOWN"
        # 처리됐거나 이전 버전이 된 요청은 설정에 따라 읽은 것으로 보여 준다(저장된 읽음 기록은 바꾸지 않음)
        auto_read = pref.auto_read_processed and state in ("PROCESSED", "SUPERSEDED")
        out.append({
            "id": str(n.id), "kind": n.kind, "created_at": n.created_at.isoformat(), "read": n.read_at is not None or auto_read,
            "accessible": accessible,
            # 접근권한이 사라진 노트는 제목·번호·상태를 보여주지 않는다
            "title": rev.snapshot_json.get("title") if accessible else None,
            "display_number": rev.note.display_number if accessible else None,
            "note_id": str(rev.note_id) if accessible else None,
            "revision_no": rev.revision_no if accessible else None,
            "state": state,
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


# ---- 사용자별 설정 (A-33) ----

MUTABLE_KINDS = {"REVIEW_APPROVED", "REVIEW_RETURNED"}  # 검토 요청은 끌 수 없다(검토 누락 방지)
HIDE_DAYS = {None, 7, 30, 90}
GROUPINGS = {"NOTE", "TIME"}
PREF_FIELDS = ("muted_kinds", "auto_read_processed", "hide_read_after_days", "grouping", "show_unread_badge")


def _pref(user_id) -> NotificationPreference:
    return NotificationPreference.objects.filter(user_id=user_id).first() or NotificationPreference(user_id=user_id)


def _pref_view(p: NotificationPreference) -> dict:
    return {f: getattr(p, f) for f in PREF_FIELDS}


def get_preferences(actor: ActorContext) -> dict:
    return _pref_view(_pref(actor.user_id))


def set_preferences(actor: ActorContext, changes: dict, meta) -> dict:
    from apps.audit.services import append_event
    from apps.core.contracts import ResourceRef

    if not isinstance(changes, dict) or set(changes) - set(PREF_FIELDS):
        raise ValidationFailedError(fields={"preferences": "알 수 없는 설정입니다."})
    errors = {}
    muted = changes.get("muted_kinds", None)
    if "muted_kinds" in changes and (not isinstance(muted, list) or set(muted) - MUTABLE_KINDS):
        errors["muted_kinds"] = "검토 요청 알림은 끌 수 없습니다. 승인·반려 알림만 끌 수 있습니다."
    for f in ("auto_read_processed", "show_unread_badge"):
        if f in changes and not isinstance(changes[f], bool):
            errors[f] = "켜기/끄기 값이어야 합니다."
    if "hide_read_after_days" in changes and changes["hide_read_after_days"] not in HIDE_DAYS:
        errors["hide_read_after_days"] = "숨기지 않음·7·30·90일 중에서 고르세요."
    if "grouping" in changes and changes["grouping"] not in GROUPINGS:
        errors["grouping"] = "노트별(NOTE) 또는 시간순(TIME)"
    if errors:
        raise ValidationFailedError(fields=errors)
    p = _pref(actor.user_id)
    for f, v in changes.items():
        setattr(p, f, sorted(set(v)) if f == "muted_kinds" else v)
    p.save()
    append_event(actor, "notification.preferences_changed", ResourceRef("user", actor.user_id), meta)
    return _pref_view(p)


def unread_summary(actor: ActorContext) -> dict:
    """메뉴 배지용. 끈 종류·자동 읽음 설정을 목록과 같은 규칙으로 반영한다."""
    return {"unread": sum(1 for n in list_notifications(actor) if not n["read"]),
            "show_badge": _pref(actor.user_id).show_unread_badge}
