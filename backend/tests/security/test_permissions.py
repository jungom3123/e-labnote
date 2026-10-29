"""T02 — FR-003, NFR-001 / AT-005, AT-007."""
import uuid

import pytest

from apps.core.contracts import ResourceRef
from tests.conftest import actor_for, meta

pytestmark = pytest.mark.django_db

A, B = uuid.uuid4(), uuid.uuid4()


def proj(pid):
    return ResourceRef("project", pid)


def g(action, scope_type="PROJECT", scope_id=A, ownership="ANY"):
    return {"action": action, "scope_type": scope_type, "scope_id": str(scope_id) if scope_id else None, "ownership": ownership}


def c(action, effect="ALLOW", ownership="ANY"):
    """/access 요청의 Custom 한 줄. 범위는 바깥 구조(system/projects/collections)가 정한다."""
    return {"action": action, "ownership": ownership, "effect": effect}


def in_project(*custom, pid=A, roles=()):
    return {"projects": [{"project_id": str(pid), "roles": list(roles), "custom": list(custom)}]}


def give(user, *grants):
    from apps.authorization.models import PermissionGrant

    for x in grants:
        PermissionGrant.objects.create(
            user=user, action=x["action"], scope_type=x["scope_type"],
            scope_id=x["scope_id"], ownership=x["ownership"],
        )


def code_of(excinfo):
    return excinfo.value.code


def test_default_deny_and_project_isolation(make_user):
    from apps.authorization.services import authorize
    from apps.core.errors import PermissionDeniedError

    u = make_user()
    with pytest.raises(PermissionDeniedError):
        authorize(actor_for(u), "notes.read", proj(A))
    give(u, g("notes.read"))
    authorize(actor_for(u), "notes.read", proj(A))
    with pytest.raises(PermissionDeniedError):
        authorize(actor_for(u), "notes.read", proj(B))
    with pytest.raises(PermissionDeniedError):
        authorize(actor_for(u), "no.such.action", proj(A))


def test_self_vs_any_ownership(make_user):
    from apps.authorization.services import authorize
    from apps.core.errors import PermissionDeniedError

    u, other = make_user(), make_user()
    give(u, g("notes.edit", ownership="SELF"))
    authorize(actor_for(u), "notes.edit", proj(A), owner_id=u.id)
    with pytest.raises(PermissionDeniedError):
        authorize(actor_for(u), "notes.edit", proj(A), owner_id=other.id)
    give(u, g("notes.edit", ownership="ANY"))
    authorize(actor_for(u), "notes.edit", proj(A), owner_id=other.id)


def test_inactive_user_is_denied_even_with_grants(make_user):
    from apps.authorization.services import authorize
    from apps.core.errors import PermissionDeniedError

    u = make_user()
    give(u, g("notes.read"))
    actor = actor_for(u)
    u.is_active = False
    u.save()
    with pytest.raises(PermissionDeniedError):
        authorize(actor, "notes.read", proj(A))


def test_allowed_scope_ids_for_querysets(make_user):
    from apps.authorization.services import allowed_scope

    u = make_user()
    give(u, g("notes.draft.read", scope_id=A, ownership="ANY"), g("notes.draft.read", scope_id=B, ownership="SELF"))
    scope = allowed_scope(actor_for(u), "notes.draft.read")
    assert scope.any_ids == {A} and scope.self_ids == {B}


def test_project_manager_cannot_grant_outside_delegation(make_user):
    from apps.authorization.access import replace_access
    from apps.core.errors import PermissionDeniedError

    mgr, target = make_user(), make_user()
    give(mgr, g("permissions.manage"), g("notes.read"))

    def attempt(data):
        return replace_access(actor_for(mgr), target.id, data, actor_for(target).authz_epoch, meta())

    attempt(in_project(c("notes.read")))  # 보유·관리 범위 안
    for bad in (
        in_project(c("notes.read"), pid=B),                          # 다른 프로젝트
        {"system": {"roles": [], "custom": [c("users.manage")]}},    # 시스템 권한
        in_project(c("notes.edit")),                                 # 본인이 갖지 않은 권한
        in_project(c("permissions.manage")),                         # 관리자 권한 생성
    ):
        with pytest.raises(PermissionDeniedError):
            attempt(bad)


def test_replace_keeps_grants_outside_managers_range(make_user):
    from apps.authorization.access import replace_access
    from apps.authorization.models import PermissionGrant

    mgr, target = make_user(), make_user()
    give(mgr, g("permissions.manage"), g("notes.read"))
    give(target, g("notes.read", scope_id=B), g("notes.read"))

    replace_access(actor_for(mgr), target.id, in_project(), actor_for(target).authz_epoch, meta())
    left = list(PermissionGrant.objects.filter(user=target).values_list("scope_id", flat=True))
    assert left == [B]


def test_concurrent_edit_conflict(make_user):
    from apps.authorization.access import replace_access
    from apps.core.errors import DomainError

    admin, target = make_user(admin=True), make_user()
    epoch = actor_for(target).authz_epoch
    first = replace_access(actor_for(admin), target.id, in_project(c("notes.read")), epoch, meta())
    assert first.version == epoch + 1
    with pytest.raises(DomainError) as e:
        replace_access(actor_for(admin), target.id, in_project(c("notes.read"), pid=B), epoch, meta())
    assert code_of(e) == "STATE_CONFLICT"


def test_invalid_action_scope_combination(make_user):
    from apps.authorization.access import replace_access
    from apps.core.errors import DomainError

    admin, target = make_user(admin=True), make_user()
    for bad in (
        in_project(c("users.manage")),
        {"system": {"roles": [], "custom": [c("notes.review")]}},
        in_project(c("notes.read", ownership="SELF")),
        in_project(c("bogus")),
    ):
        with pytest.raises(DomainError) as e:
            replace_access(actor_for(admin), target.id, bad, actor_for(target).authz_epoch, meta())
        assert code_of(e) == "VALIDATION_FAILED"


def test_last_system_admin_cannot_drop_own_management(make_user):
    from apps.authorization.access import replace_access
    from apps.core.errors import DomainError

    admin = make_user(admin=True)
    no_roles = {"system": {"roles": [], "custom": []}}
    with pytest.raises(DomainError) as e:
        replace_access(actor_for(admin), admin.id, no_roles, actor_for(admin).authz_epoch, meta())
    assert code_of(e) == "STATE_CONFLICT"


def test_preview_does_not_persist(make_user):
    from apps.authorization.access import preview_access
    from apps.authorization.models import PermissionGrant

    admin, target = make_user(admin=True), make_user()
    give(target, g("notes.read", scope_id=B))
    result = preview_access(actor_for(admin), target.id, in_project(c("notes.read")))
    assert [x["scope_id"] for x in result["added"]] == [str(A)]
    assert [x["scope_id"] for x in result["removed"]] == [str(B)]
    assert PermissionGrant.objects.filter(user=target).count() == 1


def test_revocation_applies_to_next_request(api, make_user):
    make_user("admin", admin=True)
    target = make_user("kim")
    give(target, g("notes.read"))
    kim = api()
    kim.login("kim")
    caps = kim.get("/api/v1/me/capabilities").json()["data"]
    assert {"action": "notes.read", "scope_type": "PROJECT", "scope_id": str(A), "ownership": "ANY"} in caps["grants"]

    admin = api()
    admin.login("admin")
    epoch = admin.get(f"/api/v1/users/{target.id}/access").json()["data"]["authz_epoch"]
    res = admin.put(
        f"/api/v1/users/{target.id}/access",
        {"system": {"roles": [], "custom": []}, "projects": [], "expected_authz_epoch": epoch, "reason": "역할 변경"},
        key="k1",
    )
    assert res.status_code == 200
    assert kim.get("/api/v1/me/capabilities").json()["data"]["grants"] == []


def test_permission_change_is_audited_with_reason(api, make_user):
    from apps.audit.models import AuditEvent

    make_user("admin", admin=True)
    target = make_user("kim")
    admin = api()
    admin.login("admin")
    path = f"/api/v1/users/{target.id}/access"
    no_reason = admin.put(path, {**in_project(c("notes.read")), "expected_authz_epoch": 0}, key="k1")
    assert no_reason.status_code == 400
    admin.put(path, {**in_project(c("notes.read")), "expected_authz_epoch": 0, "reason": "합류"}, key="k2")
    assert AuditEvent.objects.filter(action="permission.changed", resource_id=target.id, reason="합류").exists()


def test_non_manager_cannot_view_or_edit_grants(api, make_user):
    make_user("kim")
    other = make_user("lee")
    kim = api()
    kim.login("kim")
    assert kim.get(f"/api/v1/users/{other.id}/access").status_code == 403
    res = kim.put(f"/api/v1/users/{other.id}/access", {"projects": [], "expected_authz_epoch": 0, "reason": "x"}, key="k")
    assert res.status_code == 403
    res = kim.post(f"/api/v1/users/{other.id}/access/preview", {"projects": []})
    assert res.status_code == 403


def test_user_list_requires_management_grant(api, make_user):
    make_user("admin", admin=True)
    make_user("kim")
    kim = api()
    kim.login("kim")
    assert kim.get("/api/v1/users").status_code == 403
    admin = api()
    admin.login("admin")
    names = [u["login_name"] for u in admin.get("/api/v1/users").json()["data"]]
    assert names == ["admin", "kim"]
