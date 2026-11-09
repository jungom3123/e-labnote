"""역할 3개(Manager·Approver·Author) + 소유자 규칙표 (T35, A-52~A-56). 표에 없는 action은 거부한다."""
from dataclasses import dataclass, field
from uuid import UUID

from apps.core.contracts import ResourceRef

POLICY_VERSION = "2026-11-10.1"
SYSTEM = ResourceRef("system", UUID(int=0))

ROLE_MANAGER, ROLE_APPROVER, ROLE_AUTHOR = "role.manager", "role.approver", "role.author"


@dataclass
class Roles:
    manager: bool = False
    approver: bool = False
    author_project_ids: set = field(default_factory=set)


def _author(r: Roles, t: ResourceRef) -> bool:
    return t.resource_type == "project" and UUID(str(t.resource_id)) in r.author_project_ids


def _is_owner(owner_id, actor_id) -> bool:
    return owner_id is not None and owner_id == actor_id


def _login(r, t, o, u): return True
def _owner(r, t, o, u): return _is_owner(o, u)
def _manager(r, t, o, u): return r.manager
def _approver(r, t, o, u): return r.approver
def _author_rule(r, t, o, u): return _author(r, t)
def _author_owner(r, t, o, u): return _author(r, t) and _is_owner(o, u)
def _author_or_approver(r, t, o, u): return _author(r, t) or r.approver
def _owner_or_manager(r, t, o, u): return _is_owner(o, u) or r.manager
def _creator_or_any(r, t, o, u): return o is None or o == u


def _collection_rule(r, t, o, u):
    """PROJECT 범위 묶음(target=project)은 그 프로젝트 Author, 그 밖은 새로 만들면 누구나·고치면 만든 사람만."""
    return _author(r, t) if t.resource_type == "project" else _creator_or_any(r, t, o, u)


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
    "catalog.manage": _collection_rule, "templates.manage": _collection_rule,
}
