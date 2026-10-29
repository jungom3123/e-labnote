"""서버 기본 거부 권한 판정 (아키텍처 §6, API §2)."""
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Iterable, Optional
from uuid import NAMESPACE_URL, UUID, uuid5

from apps.audit.services import append_event
from apps.authorization.mode_policy import enforce_session_mode
from apps.authorization.models import PermissionGrant, Role, RoleAssignment
from apps.authorization.policy import CATALOG, POLICY_VERSION, SELF_ONLY, SYSTEM, WRITE_ACTIONS
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import PermissionDeniedError, StateConflictError, ValidationFailedError

# (action, scope_type, scope_id 문자열 또는 None, ownership)
Key = tuple


def _key(g: PermissionGrant) -> Key:
    return (g.action, g.scope_type, str(g.scope_id) if g.scope_id else None, g.ownership)


def _as_dict(k: Key) -> dict:
    return {"action": k[0], "scope_type": k[1], "scope_id": k[2], "ownership": k[3]}


def _role_ref(name: str) -> ResourceRef:
    """감사기록 resource_id는 UUID라 역할 이름에서 고정 UUID를 만든다."""
    return ResourceRef("role", uuid5(NAMESPACE_URL, f"eln:role:{name}"))


def _role_table(role_lines: Optional[dict] = None) -> dict:
    """{역할 이름: (scope_type, [(action, ownership)])}. role_lines로 일부 역할의 권한 줄을 메모리에서 바꿔 볼 수 있다."""
    table = {r.name: (r.scope_type, [(g.action, g.ownership) for g in r.grants.all()])
             for r in Role.objects.prefetch_related("grants")}
    for name, rows in (role_lines or {}).items():
        table[name] = (table[name][0], rows)
    return table


def _expand(assignments: Iterable, custom: Iterable, table: dict) -> set:
    """역할 지정 {(역할 이름, scope_id)}와 Custom {(action, scope_type, scope_id, ownership, effect)} → 실제 권한.
    (역할 권한 줄 ∪ ALLOW) − DENY. DENY ANY는 같은 범위의 SELF도 뺀다. 범위 종류는 정확히 같아야 한다(설계 §5)."""
    held, denied = set(), set()
    for name, sid in assignments:
        scope_type, rows = table[name]
        held |= {(action, scope_type, sid, own) for action, own in rows}
    for action, scope_type, sid, own, effect in custom:
        k = (action, scope_type, sid, own)
        if effect == "ALLOW":
            held.add(k)
        else:
            denied |= {k[:3] + ("ANY",), k[:3] + ("SELF",)} if own == "ANY" else {k}
    return held - denied


def _rows_of(user_ids: Iterable, active_only: bool = True) -> dict:
    """{user_id: (역할 지정 집합, Custom 집합)} — 저장된 행 그대로."""
    users = {"user__is_active": True} if active_only else {}
    rows = defaultdict(lambda: (set(), set()))
    for uid, role, sid in RoleAssignment.objects.filter(user_id__in=user_ids, **users).values_list("user_id", "role_id", "scope_id"):
        rows[uid][0].add((role, str(sid) if sid else None))
    for g in PermissionGrant.objects.filter(user_id__in=user_ids, **users):
        rows[g.user_id][1].add(_key(g) + (g.effect,))
    return rows


def _grants_of(user_ids: Iterable, role_lines: Optional[dict] = None) -> dict:
    """실제 권한 = (지정된 역할의 권한 줄 ∪ ALLOW) − DENY. 활성 사용자만 키가 있다(행이 없는 사용자는 빠진다).
    role_lines={역할 이름: [(action, ownership)]}를 주면 그 역할은 저장 전 새 권한 줄로 계산한다(역할 편집 검사용)."""
    rows = _rows_of(user_ids)
    if not rows:
        return {}
    table = _role_table(role_lines)
    return {uid: _expand(assignments, custom, table) for uid, (assignments, custom) in rows.items()}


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


def _sorted(keys) -> list:
    return [_as_dict(k) for k in sorted(keys, key=str)]


ADMIN_PAIR = [("users.manage", "SYSTEM", None, "ANY"), ("permissions.manage", "SYSTEM", None, "ANY")]


def _lock_admin_invariant() -> None:
    """불변식 '시스템 관리자(ADMIN_PAIR 보유 활성 사용자)는 한 명 이상'을 지키는 쓰기는 이 고정 행을 먼저 잠근다.
    잠금 순서는 항상 MANAGER 역할 행 → 나머지 행. 두 관리자를 동시에 빼는 요청이 _assert_admin_remains를 함께 통과하지 않는다."""
    list(Role.objects.select_for_update().filter(name="MANAGER"))


def _assert_admin_remains() -> None:
    if not any(all(k in held for k in ADMIN_PAIR) for held in _all_active_grants().values()):
        raise StateConflictError("마지막 시스템 관리자의 관리 권한은 대체 관리자 없이 제거할 수 없습니다.")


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
    """생성자에게 그 범위의 Custom ALLOW 행을 만든다(A-47, D-26). 역할 지정이 아니므로 역할을 고쳐도 바뀌지 않는다."""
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
