"""역할 정의 조회·편집 (설계 §4.1, §5.1, §5.3, §6). 역할의 권한 줄을 바꾸면 그 역할을 가진 모두에게 즉시 반영된다."""
from apps.audit.services import append_event
from apps.authorization.mode_policy import enforce_session_mode
from apps.authorization.models import Role, RoleAssignment, RoleGrant
from apps.authorization.policy import WRITE_ACTIONS
from apps.authorization.services import (
    ADMIN_PAIR, _active_grants, _assert_admin_remains, _bump_epoch, _check_item, _grants_of, _lock_admin_invariant,
    _require_any_manager, _role_ref,
)
from apps.core.contracts import ActorContext, CommandMeta, MutationResult
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once

OUT_OF_SCOPE = "이 역할의 범위에서 쓸 수 없는 기능입니다."
ROLE_SELF_CONFLICT = "작성 계열과 검토·승인·반려를 한 역할에 함께 넣을 수 없습니다."


def list_roles() -> list:
    return [
        {"name": r.name, "label": r.label, "scope_type": r.scope_type, "version": r.version,
         "grants": [{"action": g.action, "ownership": g.ownership} for g in sorted(r.grants.all(), key=lambda g: g.action)]}
        for r in Role.objects.prefetch_related("grants").order_by("name")
    ]


def require_role_viewer(actor: ActorContext) -> None:
    """역할 정의 열람은 권한 지정 담당(시스템·프로젝트) 누구나. 편집은 시스템 담당만(replace_role)."""
    enforce_session_mode(actor, "permissions.manage")
    _require_any_manager(_active_grants(actor.user_id))


def _lines(role: Role, grants) -> set:
    """요청 권한 줄 → {(action, ownership)}. 오류는 모두 fields.grants 한 문장."""
    if not isinstance(grants, list):
        raise ValidationFailedError(fields={"grants": "목록이어야 합니다."})
    out = set()
    for g in grants:
        g = g if isinstance(g, dict) else {}
        action, own = g.get("action"), g.get("ownership", "ANY")
        error = _check_item(action, role.scope_type, own, scope_error=OUT_OF_SCOPE)
        if error:
            raise ValidationFailedError(fields={"grants": error})
        out.add((action, own))
    actions = {a for a, _ in out}
    if len(actions) != len(out):
        raise ValidationFailedError(fields={"grants": "같은 기능을 두 번 넣을 수 없습니다."})
    if actions & WRITE_ACTIONS and "notes.review" in actions:
        raise ValidationFailedError(fields={"grants": ROLE_SELF_CONFLICT})
    return out


def _assert_assignees_separate(role: Role, new: set) -> None:
    """이 역할을 가진 (사람, 프로젝트)마다 저장 뒤 실제 권한으로 겸임을 검사한다(A-28). 비활성 사용자는 빈 집합이라 빠진다."""
    from apps.accounts.models import User
    from apps.projects.models import Project

    pairs = list(RoleAssignment.objects.filter(role=role, user__is_active=True, scope_id__isnull=False)
                 .order_by("id").values_list("user_id", "scope_id"))
    # 같은 사람의 역할 지정·Custom 저장과 동시에 통과하지 않도록 지정 대상 행을 잠근다(id순으로 교착 방지).
    list(User.objects.select_for_update().filter(id__in={uid for uid, _ in pairs}).order_by("id"))
    held = _grants_of({uid for uid, _ in pairs}, {role.name: sorted(new)})
    bad = []
    for uid, sid in pairs:
        keys = [k for k in held.get(uid, ()) if k[2] == str(sid)]
        if any(k[0] == "notes.review" for k in keys) and any(k[0] in WRITE_ACTIONS for k in keys):
            bad.append((uid, sid))
    if not bad:
        return
    uid, sid = bad[0]
    name = User.objects.get(id=uid).display_name
    code = Project.objects.filter(id=sid).values_list("code", flat=True).first() or str(sid)
    message = f"이 권한을 넣으면 {name}이(가) {code}에서 작성과 검토를 함께 갖게 됩니다."
    if len(bad) > 1:
        message += f" (외 {len(bad) - 1}건)"
    raise ValidationFailedError(fields={"grants": message})


def _ref(lines: set) -> str:
    return ",".join(f"{a}:{o}" for a, o in sorted(lines))


def replace_role(actor: ActorContext, name: str, grants: list, expected_version: int, meta: CommandMeta) -> MutationResult:
    """역할의 권한 줄을 통째로 교체한다. 지정 대상 전원의 authz_epoch를 올려 다음 요청부터 반영한다."""
    enforce_session_mode(actor, "permissions.manage")
    if ("permissions.manage", "SYSTEM", None, "ANY") not in _active_grants(actor.user_id):
        raise PermissionDeniedError()
    role = Role.objects.filter(name=name).first()
    if role is None:
        raise NotFoundError()
    new = _lines(role, grants)

    def apply():
        _lock_admin_invariant()  # name이 MANAGER여도 같은 트랜잭션의 재잠금이라 문제없다.
        role = Role.objects.select_for_update().get(name=name)
        if role.version != expected_version:
            raise StateConflictError()
        _assert_assignees_separate(role, new)
        old = {(g.action, g.ownership) for g in role.grants.all()}
        role.grants.all().delete()
        RoleGrant.objects.bulk_create([RoleGrant(role=role, action=a, ownership=o) for a, o in sorted(new)])
        if ({a for a, _ in old} - {a for a, _ in new}) & {k[0] for k in ADMIN_PAIR}:
            _assert_admin_remains()
        role.version += 1
        role.save(update_fields=["version", "updated_at"])
        _bump_epoch(RoleAssignment.objects.filter(role=role).values_list("user_id", flat=True))
        append_event(actor, "role.changed", _role_ref(name), meta, before_ref=_ref(old), after_ref=_ref(new))
        return _role_ref(name).resource_id, role.version

    payload = {"grants": sorted(map(str, new)), "expected": expected_version, "reason": meta.reason}
    return run_once(actor, "roles.replace", name, meta, payload, apply)
