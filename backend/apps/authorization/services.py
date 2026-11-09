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
    for action, scope_id in PermissionGrant.objects.filter(user_id=user_id, action__startswith="role.").values_list("action", "scope_id"):
        if action == ROLE_MANAGER:
            roles.manager = True
        elif action == ROLE_APPROVER:
            roles.approver = True
        elif action == ROLE_AUTHOR and scope_id:
            roles.author_project_ids.add(scope_id)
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


def has_role(user_id, role: str, project_id=None) -> bool:
    roles = _roles(user_id)
    if roles is None:
        return False
    if role == ROLE_MANAGER:
        return roles.manager
    if role == ROLE_APPROVER:
        return roles.approver
    return project_id in roles.author_project_ids


def role_holders(role: str) -> list:
    """시스템 역할(manager·approver)을 가진 활성 사용자 id. 알림 수신자·검토자 후보용."""
    return list(PermissionGrant.objects.filter(action=role, scope_type="SYSTEM", user__is_active=True)
                .values_list("user_id", flat=True).distinct())


def capabilities(actor: ActorContext) -> dict:
    from apps.accounts.models import User

    user = User.objects.get(id=actor.user_id)
    roles = _roles(actor.user_id) or Roles()
    return {
        "policy_version": POLICY_VERSION,
        "authz_epoch": user.authz_epoch,
        "roles": {"manager": roles.manager, "approver": roles.approver,
                  "author_project_ids": sorted(str(p) for p in roles.author_project_ids)},
    }


def grant_bootstrap_admin(user) -> None:
    PermissionGrant.objects.get_or_create(user=user, action=ROLE_MANAGER, scope_type="SYSTEM", scope_id=None, ownership="ANY")


# ---- 역할 관리 ----

def list_roles(actor: ActorContext) -> dict:
    from apps.accounts.models import User
    from apps.projects.models import Project

    authorize(actor, "permissions.manage", SYSTEM)
    held: dict = {}
    for uid, action, scope_id in PermissionGrant.objects.filter(action__startswith="role.").values_list("user_id", "action", "scope_id"):
        held.setdefault(uid, []).append((action, scope_id))
    users = [{
        "id": str(u.id), "login_name": u.login_name, "display_name": u.display_name, "is_active": u.is_active,
        "authz_epoch": u.authz_epoch,
        "manager": any(a == ROLE_MANAGER for a, _ in held.get(u.id, [])),
        "approver": any(a == ROLE_APPROVER for a, _ in held.get(u.id, [])),
        "author_project_ids": sorted(str(s) for a, s in held.get(u.id, []) if a == ROLE_AUTHOR and s),
    } for u in User.objects.order_by("login_name")]
    projects = [{"id": str(p.id), "code": p.code, "name": p.name, "status": p.status} for p in Project.objects.order_by("code")]
    return {"policy_version": POLICY_VERSION, "users": users, "projects": projects}


def assert_manager_remains() -> None:
    """활성 Manager 행을 잠근 뒤 센다 — 동시에 서로를 해제해도 0명이 되지 않는다."""
    if not list(PermissionGrant.objects.select_for_update().filter(action=ROLE_MANAGER, user__is_active=True).values_list("id", flat=True)):
        raise StateConflictError("마지막 Manager는 대체 Manager 없이 해제할 수 없습니다.")


def _parse_roles(data) -> tuple:
    from apps.projects.models import Project

    data = data if isinstance(data, dict) else {}
    errors = {}
    for k in ("manager", "approver"):
        if not isinstance(data.get(k), bool):
            errors[k] = "true 또는 false여야 합니다."
    raw = data.get("author_project_ids")
    ids = set()
    if not isinstance(raw, list):
        errors["author_project_ids"] = "프로젝트 ID 목록이어야 합니다."
    else:
        try:
            ids = {UUID(str(x)) for x in raw}
        except ValueError:
            errors["author_project_ids"] = "프로젝트 ID 형식이 올바르지 않습니다."
        else:
            if Project.objects.filter(id__in=ids).count() != len(ids):
                errors["author_project_ids"] = "존재하지 않는 프로젝트가 있습니다."
    if errors:
        raise ValidationFailedError(fields=errors)
    return data["manager"], data["approver"], ids


def set_roles(actor: ActorContext, user_id: UUID, data, expected_epoch: int, meta: CommandMeta) -> MutationResult:
    """세 역할을 통째로 교체한다."""
    from apps.accounts.models import User

    authorize(actor, "permissions.manage", SYSTEM)
    manager, approver, ids = _parse_roles(data)
    target = User.objects.filter(id=user_id).first()
    if target is None:
        raise NotFoundError()
    if not target.is_active:
        raise StateConflictError("비활성화된 사용자의 역할은 바꿀 수 없습니다.")

    def apply():
        user = User.objects.select_for_update().get(id=user_id)
        if user.authz_epoch != expected_epoch:
            raise StateConflictError()
        PermissionGrant.objects.filter(user=user, action__startswith="role.").delete()
        rows = [(ROLE_AUTHOR, "PROJECT", p) for p in ids]
        rows += [(ROLE_MANAGER, "SYSTEM", None)] * manager + [(ROLE_APPROVER, "SYSTEM", None)] * approver
        PermissionGrant.objects.bulk_create(
            PermissionGrant(user=user, action=a, scope_type=st, scope_id=sid, ownership="ANY") for a, st, sid in rows)
        if not manager:
            assert_manager_remains()
        old = user.authz_epoch
        user.authz_epoch += 1
        user.save(update_fields=["authz_epoch"])
        append_event(
            actor, "permission.changed", ResourceRef("user", user.id), meta, before_ref=f"authz_epoch:{old}",
            after_ref=f"authz_epoch:{user.authz_epoch} manager:{int(manager)} approver:{int(approver)} author:{len(ids)}",
        )
        return user.id, user.authz_epoch

    payload = {"manager": manager, "approver": approver, "author_project_ids": sorted(map(str, ids)),
               "expected": expected_epoch, "reason": meta.reason}
    return run_once(actor, "roles.replace", str(user_id), meta, payload, apply)


# ---- 프로젝트 수명주기 연동 ----

def _bump_epoch(user_ids) -> None:
    from apps.accounts.models import User

    User.objects.filter(id__in=list(user_ids)).update(authz_epoch=F("authz_epoch") + 1)


def grant_project_creator(actor: ActorContext, project_id: UUID, meta: CommandMeta) -> None:
    """프로젝트 생성자는 그 프로젝트의 Author가 된다(A-54)."""
    PermissionGrant.objects.get_or_create(
        user_id=actor.user_id, action=ROLE_AUTHOR, scope_type="PROJECT", scope_id=project_id, ownership="ANY")
    _bump_epoch([actor.user_id])
    append_event(actor, "permission.changed", ResourceRef("user", actor.user_id), meta, after_ref=f"creator:author:{project_id}")


def revoke_scope(scope_type: str, scope_id: UUID) -> None:
    """빈 프로젝트 삭제 시 해당 범위 grant 제거."""
    grants = PermissionGrant.objects.filter(scope_type=scope_type, scope_id=scope_id)
    users = set(grants.values_list("user_id", flat=True))
    grants.delete()
    _bump_epoch(users)
