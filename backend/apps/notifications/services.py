import datetime as dt
import uuid
from zoneinfo import ZoneInfo

from django.utils import timezone

from apps.authorization.services import has_role
from apps.core.contracts import ActorContext
from apps.core.errors import NotFoundError, ValidationFailedError
from apps.notifications.models import Notification, NotificationPreference


def notify(recipient_id, kind: str, target_id, *, target_type: str = "note_revision", dedup_key: str = None) -> None:
    """업무 트랜잭션 안에서 호출한다. 같은 알림(dedup_key)은 한 번만."""
    Notification.objects.get_or_create(
        dedup_key=dedup_key or f"{kind}:{target_id}:{recipient_id}",
        defaults={"recipient_id": recipient_id, "kind": kind, "target_type": target_type, "target_id": target_id},
    )


def local_day(now=None) -> str:
    """'하루 1회' 중복 제거 키용 서울 날짜."""
    return (now or timezone.now()).astimezone(ZoneInfo("Asia/Seoul")).strftime("%Y-%m-%d")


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


def _system_item(n: Notification, manager: bool, pref) -> dict:
    """노트가 아닌 알림(백업 기한·재설정 요청). 매번 수신자가 Manager인지 다시 확인한다."""
    from apps.accounts.models import User
    from apps.audit.models import AuditEvent

    accessible = manager
    subject, state = None, "UNKNOWN"
    if accessible and n.kind == "BACKUP_DUE":
        state = "INFO"
    elif accessible:
        target = User.objects.filter(id=n.target_id).first()
        subject = f"{target.display_name} ({target.login_name})" if target else None
        # 처리 여부는 추가 전용 감사기록에서 읽는다(별도 상태 테이블 없음)
        done = target is None or not target.is_active or AuditEvent.objects.filter(
            action__in=("user.password_reset_link_issued", "auth.password_set"), resource_id=n.target_id, at__gte=n.created_at).exists()
        state = "PROCESSED" if done else "ACTION_NEEDED"
    auto_read = pref.auto_read_processed and state == "PROCESSED"
    return {
        "id": str(n.id), "kind": n.kind, "created_at": n.created_at.isoformat(), "read": n.read_at is not None or auto_read,
        "accessible": accessible, "target_type": n.target_type, "target_id": str(n.target_id) if accessible else None, "subject": subject,
        "title": None, "display_number": None, "note_id": None, "revision_no": None,
        "state": state, "group": "system" if accessible else "restricted",
    }


def _ticket_item(n: Notification) -> dict:
    """티켓 담당자 알림(A-223). 지운 티켓은 제목·키 없이 둔다."""
    from apps.tickets.models import Ticket

    t = Ticket.objects.select_related("project").filter(id=n.target_id, deleted_at=None).first()
    return {
        "id": str(n.id), "kind": n.kind, "created_at": n.created_at.isoformat(), "read": n.read_at is not None,
        "accessible": t is not None, "target_type": n.target_type, "target_id": str(n.target_id) if t else None, "subject": None,
        "title": t.title if t else None, "display_number": f"{t.project.code}-{t.seq}" if t else None,
        "note_id": None, "revision_no": None, "state": "INFO", "group": "ticket" if t else "restricted",
    }


def list_notifications(actor: ActorContext) -> list:
    """사용자별 알림. 목록마다 대상 권한을 다시 검사하고, 볼 수 없는 기록은 제목·번호 없이 한 묶음으로 둔다."""
    from apps.notes.models import NoteRevision
    from apps.notes.services import can_view_revision

    pref = _pref(actor.user_id)
    qs = Notification.objects.filter(recipient_id=actor.user_id, cleared_at=None).exclude(kind__in=pref.muted_kinds)
    if pref.hide_read_after_days:
        qs = qs.exclude(read_at__lt=timezone.now() - dt.timedelta(days=pref.hide_read_after_days))
    manager = has_role(actor.user_id, "role.manager")
    out = []
    for n in qs.order_by("-created_at")[:100]:
        if n.target_type == "ticket":
            out.append(_ticket_item(n))
            continue
        if n.target_type != "note_revision":
            out.append(_system_item(n, manager, pref))
            continue
        rev = NoteRevision.objects.filter(id=n.target_id).select_related("note", "review").first()
        accessible = rev is not None and can_view_revision(actor, rev)
        state = _state(n, rev) if accessible else "UNKNOWN"
        # 처리됐거나 이전 버전이 된 요청은 설정에 따라 읽은 것으로 보여 준다(저장된 읽음 기록은 바꾸지 않음)
        auto_read = pref.auto_read_processed and state in ("PROCESSED", "SUPERSEDED")
        out.append({
            "id": str(n.id), "kind": n.kind, "created_at": n.created_at.isoformat(), "read": n.read_at is not None or auto_read,
            "accessible": accessible,
            "target_type": n.target_type, "target_id": str(n.target_id) if accessible else None, "subject": None,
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


def clear_read(actor: ActorContext) -> int:
    """완료된(읽은 것으로 보이는) 내 알림을 목록에서 영구히 뺀다. 행은 남겨 같은 dedup_key의 알림이 다시 생기지 않게 한다."""
    ids = [n["id"] for n in list_notifications(actor) if n["read"]]
    return Notification.objects.filter(id__in=ids, recipient_id=actor.user_id, cleared_at=None).update(cleared_at=timezone.now())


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
        raise ValidationFailedError(fields={"preferences": "알 수 없는 설정이에요."})
    errors = {}
    muted = changes.get("muted_kinds", None)
    if "muted_kinds" in changes and (not isinstance(muted, list) or set(muted) - MUTABLE_KINDS):
        errors["muted_kinds"] = "검토 요청 알림은 끌 수 없어요. 승인·반려 알림만 끌 수 있어요."
    for f in ("auto_read_processed", "show_unread_badge"):
        if f in changes and not isinstance(changes[f], bool):
            errors[f] = "켜기/끄기 값이어야 해요."
    if "hide_read_after_days" in changes and changes["hide_read_after_days"] not in HIDE_DAYS:
        errors["hide_read_after_days"] = "숨기지 않음·7·30·90일 중에서 고르세요."
    if "grouping" in changes and changes["grouping"] not in GROUPINGS:
        errors["grouping"] = "보고서별(NOTE) 또는 시간순(TIME)"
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
