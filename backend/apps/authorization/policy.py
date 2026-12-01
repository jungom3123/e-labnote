"""시스템 역할 3개(Manager·Approver·Author, 모든 프로젝트 공통) + 소유자 규칙표 (T35, A-52~A-56). 표에 없는 action은 거부한다."""
from dataclasses import dataclass
from uuid import UUID

from apps.core.contracts import ResourceRef

POLICY_VERSION = "2026-11-25.1"
SYSTEM = ResourceRef("system", UUID(int=0))

ROLE_MANAGER, ROLE_APPROVER, ROLE_AUTHOR = "role.manager", "role.approver", "role.author"


@dataclass
class Roles:
    manager: bool = False
    approver: bool = False
    author: bool = False


def _is_owner(owner_id, actor_id) -> bool:
    return owner_id is not None and owner_id == actor_id


def _login(r, t, o, u): return True
def _owner(r, t, o, u): return _is_owner(o, u)
def _manager(r, t, o, u): return r.manager
def _approver(r, t, o, u): return r.approver
def _author_rule(r, t, o, u): return r.author
def _author_owner(r, t, o, u): return r.author and _is_owner(o, u)
def _author_or_approver(r, t, o, u): return r.author or r.approver
def _owner_or_manager(r, t, o, u): return _is_owner(o, u) or r.manager
def _any_role(r, t, o, u): return r.manager or r.approver or r.author
def _creator_or_any(r, t, o, u): return o is None or o == u


def _author_creator_or_new(r, t, o, u): return r.author and (o is None or o == u)


def _catalog_rule(r, t, o, u):
    """배합표(target=project)는 Author ∧ (소유자 없음 ∨ 본인), 원료·문서·템플릿(target=SYSTEM)은 새로 만들면 누구나·고치면 만든 사람만."""
    return _author_creator_or_new(r, t, o, u) if t.resource_type == "project" else _creator_or_any(r, t, o, u)


RULES: dict = {
    "notes.read": _login, "catalog.read": _login, "assets.read": _login, "assets.download": _login,
    "audit.read": _login, "projects.create": _login, "exports.create": _login,
    "assets.upload": _creator_or_any,
    "notes.draft.read": _owner,
    "notes.create": _author_rule,
    "notes.edit": _author_owner, "notes.submit": _author_owner, "notes.amend": _author_owner,
    "notes.review": _approver,
    "comments.write": _author_or_approver,
    "notes.archive": _manager, "notes.transfer": _manager,
    "projects.update": _owner_or_manager, "projects.archive": _manager,
    "permissions.manage": _manager, "users.manage": _manager, "operations.view": _manager,
    "measurements.manage": _author_creator_or_new,
    "catalog.manage": _catalog_rule, "templates.manage": _catalog_rule,
    "tickets.read": _login, "tickets.write": _any_role, "tickets.delete": _owner_or_manager,  # D-87
    "tickets.fields": _manager,  # 추가 열은 관리자만(A-224)
}
