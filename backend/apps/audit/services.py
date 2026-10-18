from uuid import UUID
from typing import Optional

from apps.audit.models import AuditEvent
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef


def append_event(
    actor: Optional[ActorContext], action: str, target: ResourceRef, meta: CommandMeta,
    before_ref: str = "", after_ref: str = "",
) -> UUID:
    """actor=None은 로그인 전 요청(로그인·재설정 요청)."""
    event = AuditEvent.objects.create(
        actor_id=actor.user_id if actor else None,
        action=action,
        resource_type=target.resource_type,
        resource_id=target.resource_id,
        before_ref=before_ref,
        after_ref=after_ref,
        request_id=meta.request_id,
        reason=meta.reason or "",
    )
    return event.id
