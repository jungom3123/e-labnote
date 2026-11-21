"""서버 기본 거부 권한 판정 (아키텍처 §6, API §2). 역할 3개 + 소유자 검사 (T35)."""
from typing import Optional
from uuid import UUID

from django.db.models import F

from apps.audit.services import append_event
from apps.authorization.mode_policy import enforce_session_mode
from apps.authorization.models import PermissionGrant
from apps.authorization.policy import (
    POLICY_VERSION, ROLE_APPROVER, ROLE_AUTHOR, ROLE_MANAGER, RULES, SYSTEM, Roles,
)
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once


def _roles(user_id) -> Optional[Roles]:
    """매 요청 DB에서 읽는다. 비활성(또는 없는) 사용자는 None = 모두 거부."""
    from apps.accounts.models import User

    if not User.objects.filter(id=user_id, is_active=True).exists():
        return None
    roles = Roles()
    for action in PermissionGrant.objects.filter(user_id=user_id, action__startswith="role.", scope_type="SYSTEM").values_list("action", flat=True):
        if action == ROLE_MANAGER:
            roles.manager = True
        elif action == ROLE_APPROVER:
            roles.approver = True
        elif action == ROLE_AUTHOR:
            roles.author = True
    return roles


def authorize(actor: ActorContext, action: str, target: ResourceRef, owner_id: Optional[UUID] = None) -> None:
    """허용되지 않으면 PermissionDeniedError. 매 요청 DB를 조회하므로 회수는 다음 요청부터 반영된다."""
    rule = RULES.get(action)
    if rule is None:
        raise PermissionDeniedError()  # 알 수 없는 action은 기본 거부
    enforce_session_mode(actor, action)
    roles = _roles(actor.user_id)
    if roles is None or not rule(roles, target, owner_id, actor.user_id):
        raise PermissionDeniedError()


def has_role(user_id, role: str) -> bool:
    roles = _roles(user_id)
    if roles is None:
        return False
    if role == ROLE_MANAGER:
        return roles.manager
    if role == ROLE_APPROVER:
        return roles.approver
    return roles.author


def role_holders(role: str) -> list:
    """시스템 역할(manager·approver·author)을 가진 활성 사용자 id. 알림 수신자·검토자 후보용."""
    return list(PermissionGrant.objects.filter(action=role, scope_type="SYSTEM", user__is_active=True)
                .values_list("user_id", flat=True).distinct())


def capabilities(actor: ActorContext) -> dict:
    from apps.accounts.models import User

    user = User.objects.get(id=actor.user_id)
    roles = _roles(actor.user_id) or Roles()
    return {
        "policy_version": POLICY_VERSION,
        "authz_epoch": user.authz_epoch,
        "roles": {"manager": roles.manager, "approver": roles.approver, "author": roles.author},
    }


def grant_bootstrap_admin(user) -> None:
    """최초 관리자는 Manager이면서 Author다."""
    for role in (ROLE_MANAGER, ROLE_AUTHOR):
        PermissionGrant.objects.get_or_create(user=user, action=role, scope_type="SYSTEM", scope_id=None, ownership="ANY")


def grant_default_author(user) -> None:
    """모든 새 계정은 Author로 시작한다. Author와 Approver는 상호 배타다."""
    PermissionGrant.objects.get_or_create(user=user, action=ROLE_AUTHOR, scope_type="SYSTEM", scope_id=None, ownership="ANY")


# ---- 역할 관리 ----

def list_roles(actor: ActorContext) -> dict:
    from apps.accounts.models import User

    authorize(actor, "permissions.manage", SYSTEM)
    held: dict = {}
    for uid, action in PermissionGrant.objects.filter(action__startswith="role.").values_list("user_id", "action"):
        held.setdefault(uid, set()).add(action)
    from django.db.models import Count

    from apps.notes.models import Note

    # 사용자 수와 무관하게 쿼리 한 번(T48-o): 담당 인계가 필요한 작성 중 보고서 수
    counts = dict(Note.objects.filter(lifecycle_state="ACTIVE", workflow_state__in=["DRAFT", "RETURNED"])
                  .values_list("responsible_user_id").annotate(n=Count("id")))
    users = [{
        "id": str(u.id), "login_name": u.login_name, "display_name": u.display_name, "is_active": u.is_active,
        "authz_epoch": u.authz_epoch,
        "manager": ROLE_MANAGER in held.get(u.id, ()), "approver": ROLE_APPROVER in held.get(u.id, ()),
        "author": ROLE_AUTHOR in held.get(u.id, ()), "handover_count": counts.get(u.id, 0),
    } for u in User.objects.order_by("login_name")]
    return {"policy_version": POLICY_VERSION, "users": users}


def assert_manager_remains() -> None:
    """활성 Manager 행을 잠근 뒤 센다 — 동시에 서로를 해제해도 0명이 되지 않는다."""
    if not list(PermissionGrant.objects.select_for_update().filter(action=ROLE_MANAGER, user__is_active=True).values_list("id", flat=True)):
        raise StateConflictError("마지막 Manager는 대체 Manager 없이 해제할 수 없어요.")


def _parse_roles(data) -> tuple:
    data = data if isinstance(data, dict) else {}
    errors = {}
    for k in ("manager", "approver", "author"):
        if not isinstance(data.get(k), bool):
            errors[k] = "true 또는 false여야 해요."
    if errors:
        raise ValidationFailedError(fields=errors)
    if data["approver"] == data["author"]:
        raise ValidationFailedError(fields={"author": "Author와 Approver 중 하나만 고르세요."})
    return data["manager"], data["approver"], data["author"]


def set_roles(actor: ActorContext, user_id: UUID, data, expected_epoch: int, meta: CommandMeta) -> MutationResult:
    """세 역할을 통째로 교체한다."""
    from apps.accounts.models import User

    authorize(actor, "permissions.manage", SYSTEM)
    manager, approver, author = _parse_roles(data)
    target = User.objects.filter(id=user_id).first()
    if target is None:
        raise NotFoundError()
    if not target.is_active:
        raise StateConflictError("비활성화된 사용자의 역할은 바꿀 수 없어요.")

    def apply():
        user = User.objects.select_for_update().get(id=user_id)
        if user.authz_epoch != expected_epoch:
            raise StateConflictError()
        PermissionGrant.objects.filter(user=user, action__startswith="role.").delete()
        PermissionGrant.objects.bulk_create(
            PermissionGrant(user=user, action=a, scope_type="SYSTEM", scope_id=None, ownership="ANY")
            for a, on in ((ROLE_MANAGER, manager), (ROLE_APPROVER, approver), (ROLE_AUTHOR, author)) if on)
        if not manager:
            assert_manager_remains()
        old = user.authz_epoch
        user.authz_epoch += 1
        user.save(update_fields=["authz_epoch"])
        append_event(
            actor, "permission.changed", ResourceRef("user", user.id), meta, before_ref=f"authz_epoch:{old}",
            after_ref=f"authz_epoch:{user.authz_epoch} manager:{int(manager)} approver:{int(approver)} author:{int(author)}",
        )
        return user.id, user.authz_epoch

    payload = {"manager": manager, "approver": approver, "author": author,
               "expected": expected_epoch, "reason": meta.reason}
    return run_once(actor, "roles.replace", str(user_id), meta, payload, apply)


# ---- 프로젝트 수명주기 연동 ----

def _bump_epoch(user_ids) -> None:
    from apps.accounts.models import User

    User.objects.filter(id__in=list(user_ids)).update(authz_epoch=F("authz_epoch") + 1)


def revoke_scope(scope_type: str, scope_id: UUID) -> None:
    """빈 프로젝트 삭제 시 해당 범위 grant 제거."""
    grants = PermissionGrant.objects.filter(scope_type=scope_type, scope_id=scope_id)
    users = set(grants.values_list("user_id", flat=True))
    grants.delete()
    _bump_epoch(users)
