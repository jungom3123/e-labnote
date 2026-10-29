"""한 사람의 역할 지정·Custom 조회·교체 (설계 §5.1 사람 단위, §5.2, §5.3, §6).
요청은 위임 범위 안의 전체 교체다. 위임 범위 밖 행은 건드리지 않고 outside_scope_count로만 알린다."""
from dataclasses import dataclass
from typing import Optional
from uuid import UUID

from apps.audit.services import append_event
from apps.authorization.mode_policy import enforce_session_mode
from apps.authorization.models import PermissionGrant, Role, RoleAssignment
from apps.authorization.policy import POLICY_VERSION
from apps.authorization.roles import list_roles
from apps.authorization.services import (
    ADMIN_PAIR, _active_grants, _assert_admin_remains, _assert_roles_separate, _can_delegate, _check_item, _covers, _expand,
    _lock_admin_invariant, _require_any_manager, _role_table, _rows_of, _sorted, catalog,
)
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once

OUTSIDE = "위임받은 범위 밖의 권한은 바꿀 수 없습니다."
SYSTEM_DENY = "시스템 범위로 허용된 권한은 시스템 범위에서 빼세요."
SYSTEM_MANAGER = ("permissions.manage", "SYSTEM", None, "ANY")


@dataclass(frozen=True)
class AccessSpec:
    assignments: frozenset  # {(역할 이름, scope_id 문자열 또는 None)}
    custom: frozenset  # {(action, scope_type, scope_id 문자열 또는 None, ownership, effect)}


def _uuid(value) -> Optional[str]:
    try:
        return str(UUID(str(value)))
    except ValueError:
        return None


def _normalize_access(data, roles: dict) -> AccessSpec:
    """요청 본문 → AccessSpec. 빠진 system·projects·collections는 '그 범위의 지정·Custom 없음'. 오류는 모아서 422."""
    data = data if isinstance(data, dict) else {}
    errors, assignments, custom, effects = {}, set(), set(), {}

    def slot(path, scope_type, sid, entry, with_roles=True):
        if not isinstance(entry, dict):
            errors[path] = "형식이 올바르지 않습니다."
            return
        names = entry.get("roles", []) if with_roles else []
        items = entry.get("custom", [])
        if not isinstance(names, list) or not isinstance(items, list):
            errors[path] = "roles·custom은 목록이어야 합니다."
            return
        for i, name in enumerate(names):
            role = roles.get(name) if isinstance(name, str) else None
            if role is None:
                errors[f"{path}.roles.{i}"] = "알 수 없는 역할입니다."
            elif role.scope_type != scope_type:
                errors[f"{path}.roles.{i}"] = "이 범위에 지정할 수 없는 역할입니다."
            else:
                assignments.add((name, sid))
        for i, item in enumerate(items):
            item = item if isinstance(item, dict) else {}
            action, own, effect = item.get("action"), item.get("ownership", "ANY"), item.get("effect")
            error = _check_item(action, scope_type, own)
            if error is None and effect not in ("ALLOW", "DENY"):
                error = "ALLOW 또는 DENY여야 합니다."
            if error is None and effects.setdefault((scope_type, sid, action, own), effect) != effect:
                error = "같은 권한을 더하고 빼기를 함께 할 수 없습니다."
            if error:
                errors[f"{path}.custom.{i}"] = error
            else:
                custom.add((action, scope_type, sid, own, effect))

    slot("system", "SYSTEM", None, data.get("system", {}))
    for field, scope_type, id_field in (("projects", "PROJECT", "project_id"), ("collections", "COLLECTION", "collection_id")):
        entries = data.get(field, [])
        if not isinstance(entries, list):
            errors[field] = "목록이어야 합니다."
            continue
        for i, entry in enumerate(entries):
            sid = _uuid(entry.get(id_field)) if isinstance(entry, dict) else None
            if sid is None:
                errors[f"{field}.{i}.{id_field}"] = "범위 ID가 올바르지 않습니다."
                continue
            slot(f"{field}.{i}", scope_type, sid, entry, with_roles=scope_type == "PROJECT")
    if errors:
        raise ValidationFailedError(fields=errors)
    return AccessSpec(frozenset(assignments), frozenset(custom))


def _can_delegate_role(manager: set, role: Role, scope_id) -> bool:
    """역할 지정 한 줄은 그 역할의 권한 줄을 모두 위임할 수 있어야 한다(설계 §5.2). 시스템 역할은 시스템 담당만."""
    if ("permissions.manage", "SYSTEM", None, "ANY") in manager:
        return True
    sid = str(scope_id) if scope_id else None
    return (
        role.scope_type == "PROJECT"
        and ("permissions.manage", "PROJECT", sid, "ANY") in manager
        and all(_can_delegate(manager, (g.action, "PROJECT", sid, g.ownership)) for g in role.grants.all())
    )


@dataclass
class _Plan:
    current: AccessSpec
    wanted: AccessSpec
    new: AccessSpec
    add_assign: set
    remove_assign: set
    add_custom: set
    remove_custom: set
    before: set
    after: set


def _context(actor: ActorContext, target_user_id: UUID):
    from apps.accounts.models import User

    enforce_session_mode(actor, "permissions.manage")
    manager = _active_grants(actor.user_id)
    _require_any_manager(manager)
    user = User.objects.filter(id=target_user_id).first()
    if user is None:
        raise NotFoundError()
    roles = {r.name: r for r in Role.objects.prefetch_related("grants")}
    assignments, custom = _rows_of([user.id], active_only=False).get(user.id, (set(), set()))

    def delegable_assign(a):
        return _can_delegate_role(manager, roles[a[0]], a[1])

    def delegable_custom(c):
        return _can_delegate(manager, c[:4])

    return user, roles, AccessSpec(frozenset(assignments), frozenset(custom)), delegable_assign, delegable_custom, manager


def _plan_access(actor: ActorContext, target_user_id: UUID, data) -> _Plan:
    """위임 범위 안 행끼리 비교해 바꿀 행을 정하고, 저장 뒤 실제 권한으로 겸임을 검사한다."""
    _, roles, current, delegable_assign, delegable_custom, manager = _context(actor, target_user_id)
    wanted = _normalize_access(data, roles)
    add_assign = set(wanted.assignments - current.assignments)
    remove_assign = {a for a in current.assignments - wanted.assignments if delegable_assign(a)}
    add_custom = set(wanted.custom - current.custom)
    remove_custom = {c for c in current.custom - wanted.custom if delegable_custom(c)}
    if not all(map(delegable_assign, add_assign)) or not all(map(delegable_custom, add_custom)):
        raise PermissionDeniedError(OUTSIDE)
    # DENY 행은 시스템 담당만 지울 수 있다. 프로젝트 담당에게도 보이므로(GET) 조용히 남기지 않고, 빠뜨리면 403으로 알린다.
    # 전체 교체라 화면이 받은 행을 그대로 돌려보내면 통과하고, 지우려 할 때만 막힌다(Manager가 건 DENY가 사라지지 않음).
    if SYSTEM_MANAGER not in manager and any(c[4] == "DENY" for c in remove_custom):
        raise PermissionDeniedError(OUTSIDE)
    new = AccessSpec(
        frozenset((current.assignments - remove_assign) | add_assign),
        frozenset((current.custom - remove_custom) | add_custom),
    )
    table = _role_table()
    after = _expand(new.assignments, new.custom, table)
    _assert_roles_separate(after)
    # _covers는 SYSTEM 키를 먼저 인정하므로 그 아래 범위의 DENY는 효과가 없다. 저장해 놓고 안 듣는 일이 없게 거부한다.
    # 이번에 새로 넣는 행만 본다. 이미 저장된 DENY는 나중에 SYSTEM 역할이 바뀌어 무효가 돼도 프로젝트 담당이 지울 수 없으니 막지 않는다.
    if any(c[4] == "DENY" and c[1] != "SYSTEM" and _covers(after, c[0], "SYSTEM", None, c[3]) for c in add_custom):
        raise ValidationFailedError(fields={"custom": SYSTEM_DENY})
    return _Plan(current, wanted, new, add_assign, remove_assign, add_custom, remove_custom,
                 _expand(current.assignments, current.custom, table), after)


def _state_ref(epoch: int, spec: AccessSpec) -> str:
    """감사기록용 전체 상태(위임 범위 밖 행 포함). 이 줄만으로 변경 전후를 되살릴 수 있어야 한다."""
    roles = ",".join(sorted(f"{name}@{sid or 'SYSTEM'}" for name, sid in spec.assignments))
    custom = ",".join(sorted(f"{a}:{st}:{sid or '-'}:{own}:{effect}" for a, st, sid, own, effect in spec.custom))
    return f"authz_epoch:{epoch} roles:{roles} custom:{custom}"


def _custom_dict(c) -> dict:
    return {"action": c[0], "ownership": c[3], "effect": c[4]}


def user_access(actor: ActorContext, target_user_id: UUID) -> dict:
    """권한 화면 조회. 위임 범위 안 행만 보여 주고 나머지는 개수만 센다.

    시스템 담당이 아니면 projects는 본인이 permissions.manage를 가진 프로젝트만, collections는 빈 목록이다
    (자료 묶음 행은 시스템 담당만 위임할 수 있다). effective는 대상의 실제 권한 전체를 그대로 보여 준다(O-20)."""
    from apps.catalog.models import Collection
    from apps.projects.models import Project

    user, _, current, delegable_assign, delegable_custom, manager = _context(actor, target_user_id)
    assign = {a for a in current.assignments if delegable_assign(a)}
    custom = {c for c in current.custom if delegable_custom(c)}

    def roles_at(sid):
        return sorted(name for name, s in assign if s == sid)

    def custom_at(scope_type, sid):
        return [_custom_dict(c) for c in sorted(custom) if c[1] == scope_type and c[2] == sid]

    # 모든 사용자가 SYSTEM notes.read를 가져 목록 범위(visible_project_ids)는 전체가 되므로, 위임할 수 있는 프로젝트로 좁힌다
    system = SYSTEM_MANAGER in manager
    managed = {k[2] for k in manager if k[:2] == ("permissions.manage", "PROJECT") and k[3] == "ANY"}
    projects = Project.objects.all() if system else Project.objects.filter(id__in=managed)
    return {
        "user_id": str(user.id),
        "authz_epoch": user.authz_epoch,
        "policy_version": POLICY_VERSION,
        "system": {"roles": roles_at(None), "custom": custom_at("SYSTEM", None)},
        "projects": [
            {"project_id": str(p.id), "code": p.code, "name": p.name,
             "roles": roles_at(str(p.id)), "custom": custom_at("PROJECT", str(p.id))}
            for p in projects.order_by("code")
        ],
        "collections": [
            {"collection_id": str(x.id), "name": x.name, "custom": custom_at("COLLECTION", str(x.id))}
            for x in (Collection.objects.order_by("name") if system else [])
        ],
        "effective": _sorted(_active_grants(user.id)),
        "catalog": catalog(),
        "roles": list_roles(),
        "outside_scope_count": len(current.assignments) - len(assign) + len(current.custom) - len(custom),
    }


def preview_access(actor: ActorContext, target_user_id: UUID, data) -> dict:
    """저장하지 않고 실제 권한 기준 차이를 돌려준다."""
    p = _plan_access(actor, target_user_id, data)
    return {"added": _sorted(p.after - p.before), "removed": _sorted(p.before - p.after), "effective": _sorted(p.after)}


def replace_access(
    actor: ActorContext, target_user_id: UUID, data, expected_epoch: int, meta: CommandMeta
) -> MutationResult:
    """위임 범위 안의 역할 지정·Custom을 통째로 교체한다. 그 사용자의 authz_epoch를 올린다."""
    from apps.accounts.models import User

    wanted = _plan_access(actor, target_user_id, data).wanted  # 권한·검증 오류를 요청키 기록 전에 확인

    def apply():
        _lock_admin_invariant()
        # 역할 편집도 지정 대상 사용자 행을 잠그므로 이 잠금으로 겸임 검사가 엇갈리지 않는다.
        user = User.objects.select_for_update().get(id=target_user_id)
        if user.authz_epoch != expected_epoch:
            raise StateConflictError()
        p = _plan_access(actor, target_user_id, data)
        for name, sid in p.remove_assign:
            RoleAssignment.objects.filter(user=user, role_id=name, scope_id=sid).delete()
        for name, sid in p.add_assign:
            RoleAssignment.objects.create(user=user, role_id=name, scope_id=sid)
        for action, scope_type, sid, own, effect in p.remove_custom:
            PermissionGrant.objects.filter(
                user=user, action=action, scope_type=scope_type, scope_id=sid, ownership=own, effect=effect
            ).delete()
        for action, scope_type, sid, own, effect in p.add_custom:
            PermissionGrant.objects.create(
                user=user, action=action, scope_type=scope_type, scope_id=sid, ownership=own, effect=effect
            )
        if (p.before - p.after) & set(ADMIN_PAIR):
            _assert_admin_remains()
        old = user.authz_epoch
        user.authz_epoch += 1
        user.save(update_fields=["authz_epoch"])
        added = len(p.add_assign) + len(p.add_custom)
        removed = len(p.remove_assign) + len(p.remove_custom)
        append_event(
            actor, "permission.changed", ResourceRef("user", user.id), meta, before_ref=_state_ref(old, p.current),
            after_ref=f"{_state_ref(user.authz_epoch, p.new)} +{added} -{removed}",
        )
        return user.id, user.authz_epoch

    payload = {
        "assignments": sorted(map(str, wanted.assignments)), "custom": sorted(map(str, wanted.custom)),
        "expected": expected_epoch, "reason": meta.reason,
    }
    return run_once(actor, "access.replace", str(target_user_id), meta, payload, apply)
