"""서버 기본 거부 권한 판정 (아키텍처 §6, API §2)."""
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Iterable, Optional
from uuid import NAMESPACE_URL, UUID, uuid5

from apps.audit.services import append_event
from apps.authorization.mode_policy import enforce_session_mode
from apps.authorization.models import PermissionGrant, Role, RoleAssignment
from apps.authorization.policy import CATALOG, POLICY_VERSION, SELF_ONLY, SYSTEM, WRITE_ACTIONS
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef
from apps.core.errors import (
    NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError,
)
from apps.core.idempotency import run_once

# (action, scope_type, scope_id 문자열 또는 None, ownership)
Key = tuple


def _key(g: PermissionGrant) -> Key:
    return (g.action, g.scope_type, str(g.scope_id) if g.scope_id else None, g.ownership)


def _as_dict(k: Key) -> dict:
    return {"action": k[0], "scope_type": k[1], "scope_id": k[2], "ownership": k[3]}


def _role_ref(name: str) -> ResourceRef:
    """감사기록 resource_id는 UUID라 역할 이름에서 고정 UUID를 만든다."""
    return ResourceRef("role", uuid5(NAMESPACE_URL, f"eln:role:{name}"))


def _grants_of(user_ids: Iterable, role_lines: Optional[dict] = None) -> dict:
    """실제 권한 = (지정된 역할의 권한 줄 ∪ ALLOW) − DENY. 활성 사용자만 키가 있다(행이 없는 사용자는 빠진다).
    role_lines={역할 이름: [(action, ownership)]}를 주면 그 역할은 저장 전 새 권한 줄로 계산한다(역할 편집 검사용)."""
    allow, deny = defaultdict(set), defaultdict(set)
    role_lines = role_lines or {}
    for a in (RoleAssignment.objects.filter(user_id__in=user_ids, user__is_active=True)
              .select_related("role").prefetch_related("role__grants")):
        sid = str(a.scope_id) if a.scope_id else None
        rows = role_lines[a.role_id] if a.role_id in role_lines else [(rg.action, rg.ownership) for rg in a.role.grants.all()]
        allow[a.user_id] |= {(action, a.role.scope_type, sid, own) for action, own in rows}
    for g in PermissionGrant.objects.filter(user_id__in=user_ids, user__is_active=True):
        if g.effect == "ALLOW":
            allow[g.user_id].add(_key(g))
        else:  # DENY ANY는 같은 범위의 SELF도 뺀다. 범위 종류는 정확히 같아야 한다(설계 §5).
            k = _key(g)
            deny[g.user_id] |= {k[:3] + ("ANY",), k[:3] + ("SELF",)} if k[3] == "ANY" else {k}
    return {uid: held - deny[uid] for uid, held in allow.items()}


def _active_grants(user_id) -> set:
    return _grants_of([user_id]).get(user_id, set())


def _all_active_grants() -> dict:
    from apps.accounts.models import User

    return _grants_of(User.objects.filter(is_active=True).values_list("id", flat=True))


def _covers(held: set, action: str, scope_type: str, scope_id: Optional[str], ownership: str = "ANY") -> bool:
    """held 집합이 (action, scope)를 허용하는가. SYSTEM grant는 SYSTEM을 허용 범위로 갖는 기능에서 전체를 포함."""
    owns = ["ANY", "SELF"] if ownership == "SELF" else ["ANY"]
    if any((action, "SYSTEM", None, o) in held for o in owns):
        return True
    return any((action, scope_type, scope_id, o) in held for o in owns)


def authorize(actor: ActorContext, action: str, target: ResourceRef, owner_id: Optional[UUID] = None) -> None:
    """허용되지 않으면 PermissionDeniedError. 매 요청 DB를 조회하므로 회수는 다음 요청부터 반영된다."""
    if action not in CATALOG:
        raise PermissionDeniedError()
    enforce_session_mode(actor, action)
    held = _active_grants(actor.user_id)
    scope_type = "SYSTEM" if target.resource_type == "system" else target.resource_type.upper()
    scope_id = None if scope_type == "SYSTEM" else str(target.resource_id)
    if _covers(held, action, scope_type, scope_id):
        return
    if CATALOG[action][1] and owner_id == actor.user_id and _covers(held, action, scope_type, scope_id, "SELF"):
        return
    raise PermissionDeniedError()


@dataclass
class AllowedScope:
    system: bool = False
    any_ids: set = field(default_factory=set)
    self_ids: set = field(default_factory=set)  # 본인 소유분만 허용되는 범위 (any_ids 제외)


def allowed_scope(actor: ActorContext, action: str) -> AllowedScope:
    """목록·검색 쿼리 범위용. 호출자는 any_ids 전체 + self_ids 중 본인 소유로 필터링한다."""
    scope = AllowedScope()
    for a, st, sid, own in _active_grants(actor.user_id):
        if a != action:
            continue
        if st == "SYSTEM":
            scope.system = True
        elif own == "ANY":
            scope.any_ids.add(UUID(sid))
        else:
            scope.self_ids.add(UUID(sid))
    scope.self_ids -= scope.any_ids
    return scope


def capabilities(actor: ActorContext) -> dict:
    from apps.accounts.models import User

    user = User.objects.get(id=actor.user_id)
    return {
        "policy_version": POLICY_VERSION,
        "authz_epoch": user.authz_epoch,
        "grants": [_as_dict(k) for k in sorted(_active_grants(actor.user_id), key=str)],
    }


def catalog() -> list:
    return [
        {"action": a, "label": label, "description": description, "group": group,
         "scope_types": sorted(scopes), "ownership": owns, "self_only": a in SELF_ONLY}
        for a, (scopes, owns, label, description, group) in CATALOG.items()
    ]


def assign_role(user, name: str, scope_id: Optional[UUID]) -> None:
    role = Role.objects.get(name=name)
    if (role.scope_type == "SYSTEM") != (scope_id is None):
        raise ValidationFailedError(fields={"scope_id": "이 역할의 범위와 맞지 않습니다."})
    RoleAssignment.objects.get_or_create(user=user, role=role, scope_id=scope_id)


def role_presets() -> list:
    """구 체크박스 화면의 묶음 버튼용(Task 3에서 역할 API로 교체)."""
    return [
        {"role": r.name, "label": r.label, "scope": r.scope_type,
         "grants": [{"action": g.action, "ownership": g.ownership} for g in r.grants.all()]}
        for r in Role.objects.prefetch_related("grants").order_by("name")
    ]


def grant_default_user(user) -> None:
    """로그인 사용자 기본 묶음(A-20, A-48). 회수는 DENY 행으로 한다."""
    assign_role(user, "DEFAULT_USER", None)


def grant_bootstrap_admin(user) -> None:
    assign_role(user, "MANAGER", None)
    grant_default_user(user)


def _assert_roles_separate(grants: set) -> None:
    """같은 프로젝트에서 작성 계열과 검토를 함께 가질 수 없다(A-28)."""
    reviewing = {k[2] for k in grants if k[0] == "notes.review"}
    writing = {k[2] for k in grants if k[0] in WRITE_ACTIONS}
    if reviewing & writing:
        raise ValidationFailedError(fields={"grants": "같은 프로젝트에서 Author(작성)와 Approver(검토) 권한을 함께 줄 수 없습니다."})


def holds(user_id, action: str, project_id) -> bool:
    return _covers(_active_grants(user_id), action, "PROJECT", str(project_id))


def system_grant_holders(action: str) -> list:
    """시스템 범위로 action을 가진 활성 사용자. 운영·사용자 관리 알림 수신자 선정용."""
    return [uid for uid, held in _all_active_grants().items() if any(k[0] == action and k[1] == "SYSTEM" and k[2] is None for k in held)]


def project_holders(action: str, project_id) -> list:
    """그 프로젝트에서 action을 가진 활성 사용자."""
    return [uid for uid, held in _all_active_grants().items() if _covers(held, action, "PROJECT", str(project_id))]


# ---- 권한 변경 ----

def _check_item(action, scope_type, ownership, scope_error="이 기능에 허용되지 않는 범위입니다.") -> Optional[str]:
    """권한 한 줄 검사(Custom·역할 공통). 문제가 있으면 오류 문구, 없으면 None."""
    spec = CATALOG.get(action) if isinstance(action, str) else None
    if spec is None:
        return "알 수 없는 기능입니다."
    scopes, owns = spec[0], spec[1]
    if scope_type not in scopes:
        return scope_error
    if ownership not in ("ANY", "SELF") or (ownership == "SELF" and not owns):
        return "본인/다른 사람 범위를 쓸 수 없는 기능입니다."
    if action in SELF_ONLY and ownership != "SELF":
        return "다른 사람의 초안 열람은 부여할 수 없습니다(본인만)."
    return None


def _normalize(grants) -> set:
    if not isinstance(grants, list):
        raise ValidationFailedError(fields={"grants": "목록이어야 합니다."})
    out, errors = set(), {}
    for i, g in enumerate(grants):
        g = g if isinstance(g, dict) else {}
        action, st, own = g.get("action"), g.get("scope_type"), g.get("ownership", "ANY")
        sid = g.get("scope_id")
        error = _check_item(action, st, own)
        if error:
            errors[str(i)] = error
            continue
        if st == "SYSTEM":
            sid = None
        else:
            try:
                sid = str(UUID(str(sid)))
            except ValueError:
                errors[str(i)] = "범위 ID가 올바르지 않습니다."
                continue
        out.add((action, st, sid, own))
    if errors:
        raise ValidationFailedError(fields=errors)
    return out


def _can_delegate(manager: set, k: Key) -> bool:
    """위임 범위: 시스템 권한 관리자는 전체, 프로젝트 권한 관리자는 그 프로젝트에서 본인이 가진 기능만(관리자 권한 제외)."""
    if ("permissions.manage", "SYSTEM", None, "ANY") in manager:
        return True
    action, st, sid, own = k
    return (
        st == "PROJECT"
        and action != "permissions.manage"
        and ("permissions.manage", "PROJECT", sid, "ANY") in manager
        and _covers(manager, action, st, sid, own)
    )


def _require_any_manager(manager: set) -> None:
    if not any(k[0] == "permissions.manage" for k in manager):
        raise PermissionDeniedError()


def _plan(actor: ActorContext, target_user_id: UUID, grants) -> tuple:
    from apps.accounts.models import User

    enforce_session_mode(actor, "permissions.manage")
    manager = _active_grants(actor.user_id)
    _require_any_manager(manager)
    wanted = _normalize(grants)
    if not User.objects.filter(id=target_user_id).exists():
        raise NotFoundError()
    current = {_key(g) for g in PermissionGrant.objects.filter(user_id=target_user_id, effect="ALLOW")}
    managed_current = {k for k in current if _can_delegate(manager, k)}
    to_add = wanted - current
    to_remove = managed_current - wanted
    if any(not _can_delegate(manager, k) for k in to_add | to_remove):
        raise PermissionDeniedError("위임받은 범위 밖의 권한은 바꿀 수 없습니다.")
    effective = (current - to_remove) | to_add
    # 역할에서 온 권한도 겸임 검사에 넣는다(A-28). shortcut: ALLOW와 역할이 겹친 키를 뺄 때는 놓친다, Task 3에서 실제 권한 기준으로 교체.
    _assert_roles_separate(effective | (_active_grants(target_user_id) - to_remove))
    return manager, current, to_add, to_remove, effective


def _sorted(keys) -> list:
    return [_as_dict(k) for k in sorted(keys, key=str)]


def manageable_grants(actor: ActorContext, target_user_id: UUID) -> dict:
    from apps.accounts.models import User

    manager = _active_grants(actor.user_id)
    _require_any_manager(manager)
    user = User.objects.filter(id=target_user_id).first()
    if user is None:
        raise NotFoundError()
    current = {_key(g) for g in PermissionGrant.objects.filter(user_id=target_user_id, effect="ALLOW")}
    return {
        "user_id": str(user.id),
        "authz_epoch": user.authz_epoch,
        "policy_version": POLICY_VERSION,
        "grants": _sorted(k for k in current if _can_delegate(manager, k)),
        "outside_scope_count": sum(1 for k in current if not _can_delegate(manager, k)),
    }


def preview_grants(actor: ActorContext, target_user_id: UUID, grants) -> dict:
    """저장하지 않고 실제 적용 결과를 돌려준다."""
    _, _, to_add, to_remove, effective = _plan(actor, target_user_id, grants)
    return {"added": _sorted(to_add), "removed": _sorted(to_remove), "effective": _sorted(effective)}


ADMIN_PAIR = [("users.manage", "SYSTEM", None, "ANY"), ("permissions.manage", "SYSTEM", None, "ANY")]


def _assert_admin_remains() -> None:
    if not any(all(k in held for k in ADMIN_PAIR) for held in _all_active_grants().values()):
        raise StateConflictError("마지막 시스템 관리자의 관리 권한은 대체 관리자 없이 제거할 수 없습니다.")


def replace_grants(
    actor: ActorContext, target_user_id: UUID, grants: list, expected_epoch: int, meta: CommandMeta
) -> MutationResult:
    """관리 범위 안의 grant를 통째로 교체한다. 범위 밖 grant는 그대로 둔다."""
    from apps.accounts.models import User

    _plan(actor, target_user_id, grants)  # 권한·검증 오류를 요청키 기록 전에 확인

    def apply():
        user = User.objects.select_for_update().get(id=target_user_id)
        if user.authz_epoch != expected_epoch:
            raise StateConflictError()
        _, _, to_add, to_remove, _ = _plan(actor, target_user_id, grants)
        for k in to_remove:
            PermissionGrant.objects.filter(
                user=user, action=k[0], scope_type=k[1], scope_id=k[2], ownership=k[3], effect="ALLOW"
            ).delete()
        for k in to_add:
            PermissionGrant.objects.create(user=user, action=k[0], scope_type=k[1], scope_id=k[2], ownership=k[3])
        if to_remove & set(ADMIN_PAIR):
            _assert_admin_remains()
        old = user.authz_epoch
        user.authz_epoch += 1
        user.save(update_fields=["authz_epoch"])
        append_event(
            actor, "permission.changed", ResourceRef("user", user.id), meta,
            before_ref=f"authz_epoch:{old}", after_ref=f"authz_epoch:{user.authz_epoch} +{len(to_add)} -{len(to_remove)}",
        )
        return user.id, user.authz_epoch

    payload = {"grants": sorted(map(str, _normalize(grants))), "expected": expected_epoch, "reason": meta.reason}
    return run_once(actor, "permissions.replace", str(target_user_id), meta, payload, apply)


# ---- 프로젝트 수명주기 연동 ----

# 생성자는 그 프로젝트의 관리 권한만 받는다. Author·Approver는 Manager가 프로젝트마다 지정한다(A-28, A-31, A-47).
PROJECT_CREATOR_PRESET = [
    ("projects.manage", "ANY"), ("projects.members.manage", "ANY"), ("permissions.manage", "ANY"),
]


def _bump_epoch(user_ids) -> None:
    from django.db.models import F

    from apps.accounts.models import User

    User.objects.filter(id__in=list(user_ids)).update(authz_epoch=F("authz_epoch") + 1)


COLLECTION_CREATOR_PRESET = [
    ("catalog.read", "ANY"), ("catalog.manage", "ANY"), ("templates.manage", "ANY"),
    ("assets.upload", "ANY"), ("assets.read", "ANY"), ("assets.download", "ANY"),
]


def grant_preset(actor: ActorContext, scope_type: str, scope_id: UUID, preset: list, meta: CommandMeta) -> None:
    """역할 프리셋을 실제 체크박스 grant로 복사한다(숨은 상속 없음)."""
    for action, own in preset:
        PermissionGrant.objects.get_or_create(
            user_id=actor.user_id, action=action, scope_type=scope_type, scope_id=scope_id, ownership=own
        )
    _bump_epoch([actor.user_id])
    append_event(actor, "permission.changed", ResourceRef("user", actor.user_id), meta, after_ref=f"creator:{scope_type}:{scope_id}")


def grant_project_creator(actor: ActorContext, project_id: UUID, meta: CommandMeta) -> None:
    grant_preset(actor, "PROJECT", project_id, PROJECT_CREATOR_PRESET, meta)


def revoke_scope(scope_type: str, scope_id: UUID) -> None:
    """빈 프로젝트 삭제 시 해당 범위 grant·역할 지정 제거."""
    grants = PermissionGrant.objects.filter(scope_type=scope_type, scope_id=scope_id)
    assignments = RoleAssignment.objects.filter(scope_id=scope_id)
    users = set(grants.values_list("user_id", flat=True)) | set(assignments.values_list("user_id", flat=True))
    grants.delete()
    assignments.delete()
    _bump_epoch(users)


def visible_project_ids(actor: ActorContext):
    """프로젝트 목록 범위. (전체 여부, ID 집합). 시스템 권한 관리·감사 담당은 메타데이터 전체 목록을 본다."""
    held = _active_grants(actor.user_id)
    if any((a, "SYSTEM", None, "ANY") in held for a in ("permissions.manage", "audit.read", "notes.read")):
        return True, set()
    return False, {UUID(k[2]) for k in held if k[1] == "PROJECT"}
