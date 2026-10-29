"""T28 — 역할 DB 저장·실제 권한 계산(역할 ∪ ALLOW − DENY)·0004 이관 (설계 §4, §5)."""
import importlib

import pytest

from tests.conftest import actor_for
from tests.security.test_permissions import A, B, c, g, give, proj

pytestmark = pytest.mark.django_db


def deny(user, action, scope_type="PROJECT", scope_id=A, ownership="ANY"):
    from apps.authorization.models import PermissionGrant

    PermissionGrant.objects.create(
        user=user, action=action, scope_type=scope_type, scope_id=scope_id, ownership=ownership, effect="DENY"
    )


def test_role_only(make_user):
    from apps.authorization.services import assign_role, authorize
    from apps.core.errors import PermissionDeniedError

    u = make_user()
    assign_role(u, "AUTHOR", A)
    authorize(actor_for(u), "notes.create", proj(A))
    with pytest.raises(PermissionDeniedError):
        authorize(actor_for(u), "notes.create", proj(B))


def test_role_plus_allow(make_user):
    from apps.authorization.services import assign_role, authorize

    u = make_user()
    assign_role(u, "AUTHOR", A)
    give(u, g("exports.create"))
    authorize(actor_for(u), "notes.create", proj(A))
    authorize(actor_for(u), "exports.create", proj(A))


def test_role_minus_deny(make_user):
    from apps.authorization.services import assign_role, authorize
    from apps.core.errors import PermissionDeniedError

    u = make_user()
    assign_role(u, "AUTHOR", A)
    deny(u, "notes.amend")
    with pytest.raises(PermissionDeniedError):
        authorize(actor_for(u), "notes.amend", proj(A))
    authorize(actor_for(u), "notes.create", proj(A))


def test_deny_beats_allow(make_user):
    from apps.authorization.services import authorize
    from apps.core.errors import PermissionDeniedError

    u = make_user()
    give(u, g("notes.read"))
    deny(u, "notes.read")
    with pytest.raises(PermissionDeniedError):
        authorize(actor_for(u), "notes.read", proj(A))


def test_inactive_user_has_no_grants(make_user):
    from apps.authorization.services import _active_grants, assign_role

    u = make_user()
    assign_role(u, "AUTHOR", A)
    u.is_active = False
    u.save(update_fields=["is_active"])
    assert _active_grants(u.id) == set()


def test_default_user_role_and_revocation(make_user):
    from apps.authorization.services import _active_grants, allowed_scope, grant_default_user

    u = make_user()
    grant_default_user(u)
    held = _active_grants(u.id)
    assert ("notes.read", "SYSTEM", None, "ANY") in held
    assert ("catalog.read", "SYSTEM", None, "ANY") in held
    deny(u, "notes.read", "SYSTEM", None)
    assert allowed_scope(actor_for(u), "notes.read").system is False


def test_system_grant_holders_uses_roles(make_user):
    from apps.authorization.services import system_grant_holders

    admin = make_user(admin=True)
    assert system_grant_holders("users.manage") == [admin.id]


def test_project_holders_and_reviewers(make_user):
    from apps.authorization.services import assign_role, project_holders

    u = make_user()
    assign_role(u, "APPROVER", A)
    assert project_holders("notes.review", A) == [u.id]


def test_migration_0004_from_legacy_grants(make_user):
    import django.apps

    from apps.accounts.models import User
    from apps.authorization.models import PermissionGrant, Role, RoleAssignment

    Role.objects.all().delete()
    a = User.objects.create_user(login_name="legacy-a", display_name="합성 a", password="synthetic-Pass-1234")
    b = User.objects.create_user(login_name="legacy-b", display_name="합성 b", password="synthetic-Pass-1234")
    c = User.objects.create_user(login_name="legacy-c", display_name="합성 c", password="synthetic-Pass-1234")
    c.is_active = False
    c.save(update_fields=["is_active"])
    give(a, g("notes.read", "SYSTEM", None), g("catalog.read", "SYSTEM", None), g("notes.review"))
    give(b, g("catalog.read", "SYSTEM", None))

    migration = importlib.import_module("apps.authorization.migrations.0004_roles")
    migration.forward(django.apps.apps, None)
    migration.forward(django.apps.apps, None)  # 다시 돌려도 이미 옮긴 사용자에게 DENY를 걸지 않는다

    assert Role.objects.count() == 4
    assert set(RoleAssignment.objects.filter(role_id="DEFAULT_USER").values_list("user_id", flat=True)) == {a.id, b.id}
    assert not RoleAssignment.objects.filter(user=c).exists()
    assert not PermissionGrant.objects.filter(
        user__in=[a, b], action__in=["notes.read", "catalog.read"], scope_type="SYSTEM", effect="ALLOW"
    ).exists()
    assert PermissionGrant.objects.filter(
        user=b, action="notes.read", scope_type="SYSTEM", scope_id=None, ownership="ANY", effect="DENY"
    ).exists()
    assert PermissionGrant.objects.get(user=a, action="notes.review").effect == "ALLOW"
    assert not PermissionGrant.objects.filter(user=a, effect="DENY").exists()
    assert not PermissionGrant.objects.filter(user=b, action="catalog.read", effect="DENY").exists()
    for u, epoch in ((a, 1), (b, 1), (c, 0)):
        u.refresh_from_db()
        assert u.authz_epoch == epoch


def test_migration_seed_matches_live_seed():
    """0004에 고정한 시작 역할이 시험 준비용 seed와 어긋나지 않게 한다."""
    from apps.authorization import seed

    assert importlib.import_module("apps.authorization.migrations.0004_roles").SEED_ROLES == seed.SEED_ROLES


def test_deny_any_also_removes_self_key(make_user):
    from apps.authorization.services import assign_role, authorize
    from apps.core.errors import PermissionDeniedError

    u = make_user()
    assign_role(u, "AUTHOR", A)  # notes.edit SELF
    deny(u, "notes.edit")  # ANY
    with pytest.raises(PermissionDeniedError):
        authorize(actor_for(u), "notes.edit", proj(A), owner_id=u.id)


def test_assign_role_rejects_wrong_scope_shape(make_user):
    from apps.authorization.services import assign_role
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError):
        assign_role(make_user(), "AUTHOR", None)


# ---- Task 2: 카탈로그 설명·역할 정의 API (설계 §4.3, §5.1, §5.3, §6) ----

GROUPS = {"노트", "검토·의견", "프로젝트 관리", "시스템 관리", "자료 묶음", "내보내기"}


def lines(name, *extra):
    from apps.authorization.seed import SEED_ROLES

    return [{"action": a, "ownership": o} for a, o in SEED_ROLES[name]["grants"]] + [
        {"action": a, "ownership": "ANY"} for a in extra
    ]


def test_catalog_has_description_and_group():
    from apps.authorization.services import catalog

    items = {c["action"]: c for c in catalog()}
    assert items["notes.create"]["description"] == "이 프로젝트에 새 노트를 만든다"
    assert items["notes.create"]["group"] == "노트"
    assert all(c["group"] in GROUPS and c["description"] for c in items.values())


def test_role_edit_applies_immediately(make_user):
    from apps.audit.models import AuditEvent
    from apps.authorization.models import Role
    from apps.authorization.roles import replace_role
    from apps.authorization.services import assign_role, authorize
    from tests.conftest import meta

    admin, u = make_user(admin=True), make_user()
    assign_role(u, "AUTHOR", A)
    before = actor_for(u).authz_epoch
    r = replace_role(actor_for(admin), "AUTHOR", lines("AUTHOR", "exports.create"), 1, meta())
    authorize(actor_for(u), "exports.create", proj(A))
    assert actor_for(u).authz_epoch == before + 1
    assert AuditEvent.objects.filter(action="role.changed").exists()
    assert Role.objects.get(name="AUTHOR").version == 2 == r.version


def test_role_edit_version_conflict(make_user):
    from apps.authorization.roles import replace_role
    from apps.core.errors import DomainError
    from tests.conftest import meta
    from tests.security.test_permissions import code_of

    admin = make_user(admin=True)
    with pytest.raises(DomainError) as e:
        replace_role(actor_for(admin), "AUTHOR", lines("AUTHOR"), 99, meta())
    assert code_of(e) == "STATE_CONFLICT"


def test_role_edit_rejects_out_of_scope_action(make_user):
    from apps.authorization.roles import replace_role
    from apps.core.errors import ValidationFailedError
    from tests.conftest import meta

    admin = make_user(admin=True)
    with pytest.raises(ValidationFailedError) as e:
        replace_role(actor_for(admin), "AUTHOR", lines("AUTHOR", "users.manage"), 1, meta())
    assert e.value.fields["grants"] == "이 역할의 범위에서 쓸 수 없는 기능입니다."


def test_role_edit_rejects_write_and_review_in_one_role(make_user):
    from apps.authorization.roles import replace_role
    from apps.core.errors import ValidationFailedError
    from tests.conftest import meta

    admin = make_user(admin=True)
    with pytest.raises(ValidationFailedError) as e:
        replace_role(actor_for(admin), "APPROVER", lines("APPROVER", "notes.create"), 1, meta())
    assert e.value.fields["grants"] == "작성 계열과 검토·승인·반려를 한 역할에 함께 넣을 수 없습니다."


def _author_without_write_plus_custom_review(make_user):
    """작성 계열을 뺀 Author를 가진 두 사람에게 Custom 검토를 준다. Author에 작성을 되돌리면 둘 다 겸임이 된다.
    (역할 하나에 작성·검토를 함께 넣는 것은 역할 자체 검사가 먼저 막으므로 위반은 역할 + Custom으로 만든다.)"""
    from apps.authorization.models import RoleGrant
    from apps.authorization.policy import WRITE_ACTIONS
    from apps.authorization.services import assign_role
    from apps.projects.models import Project

    RoleGrant.objects.filter(role_id="AUTHOR", action__in=WRITE_ACTIONS).delete()
    p = Project.objects.create(code="CHEM-01", name="합성")
    kim, lee = make_user("kim"), make_user("lee")
    for u in (kim, lee):
        assign_role(u, "AUTHOR", p.id)
        give(u, g("notes.review", scope_id=p.id))
    return kim, lee


def test_role_edit_conflict_message_names_user_and_project(make_user):
    from apps.authorization.roles import replace_role
    from apps.core.errors import ValidationFailedError
    from tests.conftest import meta

    admin = make_user(admin=True)
    kim, _ = _author_without_write_plus_custom_review(make_user)
    kim.display_name = "김연구"
    kim.save(update_fields=["display_name"])
    with pytest.raises(ValidationFailedError) as e:
        replace_role(actor_for(admin), "AUTHOR", lines("AUTHOR"), 1, meta())
    assert e.value.fields["grants"] == "이 권한을 넣으면 김연구이(가) CHEM-01에서 작성과 검토를 함께 갖게 됩니다. (외 1건)"


def test_role_edit_ignores_inactive_assignees(make_user):
    from apps.authorization.roles import replace_role
    from apps.core.errors import ValidationFailedError
    from tests.conftest import meta

    admin = make_user(admin=True)
    _, lee = _author_without_write_plus_custom_review(make_user)
    lee.is_active = False
    lee.save(update_fields=["is_active"])
    with pytest.raises(ValidationFailedError) as e:
        replace_role(actor_for(admin), "AUTHOR", lines("AUTHOR"), 1, meta())
    assert e.value.fields["grants"] == "이 권한을 넣으면 합성 사용자이(가) CHEM-01에서 작성과 검토를 함께 갖게 됩니다."


def test_role_edit_audit_keeps_full_lines(make_user):
    from apps.audit.models import AuditEvent
    from apps.authorization.policy import CATALOG
    from apps.authorization.roles import replace_role
    from tests.conftest import meta

    admin = make_user(admin=True)
    # 프로젝트 범위의 ANY 기능 전부(검토 제외)를 Author에 더한다. 겹치는 줄은 소유 범위가 같아 집합으로 합쳐진다.
    extra = [a for a, spec in CATALOG.items() if "PROJECT" in spec[0] and not spec[1] and a != "notes.review"]
    full = sorted({(x["action"], x["ownership"]) for x in lines("AUTHOR", *extra)})
    replace_role(actor_for(admin), "AUTHOR", [{"action": a, "ownership": o} for a, o in full], 1, meta())
    after = AuditEvent.objects.get(action="role.changed").after_ref
    assert len(after) > 200
    assert after == ",".join(f"{a}:{o}" for a, o in full)


def test_role_edit_requires_system_manager(make_user):
    from apps.authorization.roles import replace_role
    from apps.core.errors import PermissionDeniedError
    from tests.conftest import meta

    m = make_user()
    give(m, g("permissions.manage"))
    with pytest.raises(PermissionDeniedError):
        replace_role(actor_for(m), "AUTHOR", lines("AUTHOR"), 1, meta())


def test_role_edit_cannot_drop_last_admin(make_user):
    from apps.authorization.roles import replace_role
    from apps.core.errors import DomainError
    from tests.conftest import meta
    from tests.security.test_permissions import code_of

    admin = make_user(admin=True)
    kept = [x for x in lines("MANAGER") if x["action"] != "permissions.manage"]
    with pytest.raises(DomainError) as e:
        replace_role(actor_for(admin), "MANAGER", kept, 1, meta())
    assert code_of(e) == "STATE_CONFLICT"


def test_roles_api(api, make_user):
    make_user("boss", admin=True)
    a = api()
    a.login("boss")
    res = a.get("/api/v1/roles")
    assert res.status_code == 200
    data = res.json()["data"]
    assert {r["name"] for r in data["roles"]} == {"AUTHOR", "APPROVER", "MANAGER", "DEFAULT_USER"}
    assert data["catalog"] and "description" in data["catalog"][0]
    body = {"grants": lines("AUTHOR"), "expected_version": 1}
    assert a.put("/api/v1/roles/AUTHOR", body, key="k1").status_code == 400  # 사유 없음
    assert a.put("/api/v1/roles/AUTHOR", {**body, "reason": "x"}).status_code == 400  # 요청키 없음
    assert a.put("/api/v1/roles/NOPE", {**body, "reason": "x"}, key="k2").status_code == 404
    ok = a.put("/api/v1/roles/AUTHOR", {**body, "reason": "정리"}, key="k3").json()
    assert ok == {"data": {"resource_id": "AUTHOR", "version": 2, "replayed": False}, "meta": {}}


def test_roles_blocked_in_review_only_session(make_user):
    from dataclasses import replace

    from apps.authorization.mode_policy import ModeRestrictedError
    from apps.authorization.roles import replace_role
    from apps.core.contracts import SessionMode
    from tests.conftest import meta
    from tests.security.test_mobile_mode import mobile_login

    admin = make_user("boss", admin=True)
    phone = replace(actor_for(admin), mode=SessionMode.REVIEW_ONLY)
    with pytest.raises(ModeRestrictedError):
        replace_role(phone, "AUTHOR", lines("AUTHOR"), 1, meta())
    a, _ = mobile_login("boss", mode="REVIEW_ONLY")
    for res in (a.get("/api/v1/roles"), a.get(f"/api/v1/users/{admin.id}/access")):
        assert res.status_code == 403 and res.json()["error"]["code"] == "MODE_RESTRICTED"


# ---- Task 3: 한 사람의 역할 지정·Custom API (설계 §5.1 사람 단위, §5.2, §5.3, §6) ----

PERSON_CONFLICT = "같은 프로젝트에서 Author(작성)와 Approver(검토) 권한을 함께 줄 수 없습니다."
OUTSIDE = "위임받은 범위 밖의 권한은 바꿀 수 없습니다."


def access(*projects, system_roles=(), system_custom=()):
    """projects: (프로젝트 ID, 역할 이름 목록, Custom 목록) 묶음."""
    return {
        "system": {"roles": list(system_roles), "custom": list(system_custom)},
        "projects": [{"project_id": str(pid), "roles": list(rs), "custom": list(cs)} for pid, rs, cs in projects],
    }


def put_access(manager, target, data):
    from apps.authorization.access import replace_access
    from tests.conftest import meta

    return replace_access(actor_for(manager), target.id, data, actor_for(target).authz_epoch, meta())


def test_access_get_shape(api, make_user):
    from apps.authorization.services import grant_default_user
    from apps.projects.models import Project

    make_user("boss", admin=True)
    kim = make_user("kim")
    grant_default_user(kim)
    a = api()
    a.login("boss")
    res = a.get(f"/api/v1/users/{kim.id}/access")
    assert res.status_code == 200
    data = res.json()["data"]
    assert data["user_id"] == str(kim.id) and data["authz_epoch"] == 0 and data["policy_version"]
    assert data["system"] == {"roles": ["DEFAULT_USER"], "custom": []}
    common = Project.objects.get(is_common=True)
    assert {"project_id": str(common.id), "code": common.code, "name": "공통 업무", "roles": [], "custom": []} in data["projects"]
    assert {"action": "notes.read", "scope_type": "SYSTEM", "scope_id": None, "ownership": "ANY"} in data["effective"]
    assert data["catalog"] and {r["name"] for r in data["roles"]} == {"AUTHOR", "APPROVER", "MANAGER", "DEFAULT_USER"}
    assert data["collections"] == [] and data["outside_scope_count"] == 0


def test_access_put_assigns_role_and_custom(make_user):
    from apps.audit.models import AuditEvent
    from apps.authorization.models import RoleAssignment
    from apps.authorization.services import authorize, grant_default_user

    admin, kim = make_user(admin=True), make_user()
    grant_default_user(kim)
    give(kim, g("exports.create", scope_id=B))  # 요청에 없으니 지워진다
    before = actor_for(kim).authz_epoch
    r = put_access(admin, kim, access((A, ["AUTHOR"], [c("exports.create")]), system_roles=["DEFAULT_USER"]))
    assert RoleAssignment.objects.filter(user=kim, role_id="AUTHOR", scope_id=A).exists()
    authorize(actor_for(kim), "exports.create", proj(A))
    assert actor_for(kim).authz_epoch == before + 1 == r.version
    event = AuditEvent.objects.get(action="permission.changed", resource_id=kim.id)
    assert event.before_ref == f"authz_epoch:{before} roles:DEFAULT_USER@SYSTEM custom:exports.create:PROJECT:{B}:ANY:ALLOW"
    assert event.after_ref == (
        f"authz_epoch:{before + 1} roles:AUTHOR@{A},DEFAULT_USER@SYSTEM custom:exports.create:PROJECT:{A}:ANY:ALLOW +2 -1"
    )


def test_scope_deny_rejected_when_system_grant_remains(make_user):
    """시스템 범위로 허용된 기능을 프로젝트 범위 DENY로 빼면 효과가 없으므로 저장 시 거부한다."""
    from apps.authorization.access import preview_access
    from apps.authorization.services import grant_default_user, holds
    from apps.core.errors import ValidationFailedError

    admin, kim = make_user(admin=True), make_user()
    grant_default_user(kim)
    scoped = access((A, [], [c("notes.read", "DENY")]), system_roles=["DEFAULT_USER"])
    for call in (lambda: put_access(admin, kim, scoped), lambda: preview_access(actor_for(admin), kim.id, scoped)):
        with pytest.raises(ValidationFailedError) as e:
            call()
        assert e.value.fields["custom"] == "시스템 범위로 허용된 권한은 시스템 범위에서 빼세요."
    assert holds(kim.id, "notes.read", A)
    put_access(admin, kim, access(system_roles=["DEFAULT_USER"], system_custom=[c("notes.read", "DENY")]))
    assert not holds(kim.id, "notes.read", A)


def test_project_manager_cannot_remove_deny(make_user):
    """Manager가 건 DENY는 프로젝트 담당의 전체 교체로 사라지지 않는다. 빠뜨리면 403, 그대로 보내면 통과."""
    from apps.authorization.models import PermissionGrant
    from apps.authorization.services import assign_role
    from apps.core.errors import PermissionDeniedError

    admin, pm, x = make_user(admin=True), make_user(), make_user()
    assign_role(pm, "APPROVER", A)
    give(pm, g("permissions.manage"))
    put_access(admin, x, access((A, [], [c("comments.write", "DENY")])))
    with pytest.raises(PermissionDeniedError) as e:
        put_access(pm, x, access((A, ["APPROVER"], [])))
    assert e.value.message == OUTSIDE
    put_access(pm, x, access((A, ["APPROVER"], [c("comments.write", "DENY")])))
    assert PermissionGrant.objects.filter(
        user=x, action="comments.write", scope_type="PROJECT", scope_id=A, effect="DENY"
    ).exists()


def test_existing_ineffective_deny_does_not_block_pm(make_user):
    """저장된 프로젝트 DENY가 SYSTEM 역할 변경으로 무효가 돼도, 담당이 그대로 다시 보내면 422/403 없이 통과한다."""
    from apps.authorization.models import PermissionGrant, Role
    from apps.authorization.roles import replace_role
    from apps.authorization.services import assign_role, grant_default_user, holds
    from tests.conftest import meta

    admin, pm, x = make_user(admin=True), make_user(), make_user()
    assign_role(pm, "APPROVER", A)
    give(pm, g("permissions.manage"))
    grant_default_user(x)
    only_catalog = [{"action": "catalog.read", "ownership": "ANY"}]
    replace_role(actor_for(admin), "DEFAULT_USER", only_catalog, Role.objects.get(name="DEFAULT_USER").version, meta())
    put_access(admin, x, access((A, ["APPROVER"], [c("notes.read", "DENY")]), system_roles=["DEFAULT_USER"]))
    assert not holds(x.id, "notes.read", A)  # 이 시점엔 DENY가 듣는다
    version = Role.objects.get(name="DEFAULT_USER").version
    replace_role(actor_for(admin), "DEFAULT_USER", lines("DEFAULT_USER"), version, meta())
    assert holds(x.id, "notes.read", A)  # 이제 프로젝트 DENY는 SYSTEM 허용에 가려진다
    put_access(pm, x, access((A, ["APPROVER"], [c("notes.read", "DENY")])))
    assert PermissionGrant.objects.filter(user=x, action="notes.read", scope_id=A, effect="DENY").exists()


def test_project_manager_view_and_put_keep_system_rows(make_user):
    """프로젝트 담당은 자기 프로젝트만 보고(자료 묶음 없음), 그 PUT은 시스템 범위 역할·Custom을 지우지 않는다(F1)."""
    from apps.authorization.access import user_access
    from apps.authorization.models import PermissionGrant, RoleAssignment
    from apps.authorization.services import assign_role, grant_default_user
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project
    from tests.conftest import meta

    admin, pm, x = make_user(admin=True), make_user(), make_user()
    mine = create_project(actor_for(admin), ProjectInput("P-1", "합성"), meta())
    create_project(actor_for(admin), ProjectInput("P-2", "다른"), meta())
    assign_role(pm, "APPROVER", mine)
    give(pm, g("permissions.manage", scope_id=mine))
    grant_default_user(x)
    put_access(admin, x, access(system_roles=["DEFAULT_USER"], system_custom=[c("exports.archive_all")]))

    view = user_access(actor_for(pm), x.id)
    assert [p["project_id"] for p in view["projects"]] == [str(mine)]
    assert view["system"] == {"roles": [], "custom": []} and view["collections"] == []
    assert view["outside_scope_count"] == 2
    assert len(user_access(actor_for(admin), x.id)["projects"]) > 1

    put_access(pm, x, access((mine, ["APPROVER"], [])))
    assert RoleAssignment.objects.filter(user=x, role_id="DEFAULT_USER", scope_id=None).exists()
    assert PermissionGrant.objects.filter(user=x, action="exports.archive_all", scope_type="SYSTEM", effect="ALLOW").exists()
    assert RoleAssignment.objects.filter(user=x, role_id="APPROVER", scope_id=mine).exists()


def test_access_put_conflict_on_person(make_user):
    """이미 Author인 사람에게 Custom으로 검토를 켜면 실제 권한 기준으로 막힌다(구 API 회귀 시험 이전)."""
    from apps.authorization.services import assign_role
    from apps.core.errors import ValidationFailedError

    admin, kim = make_user(admin=True), make_user()
    assign_role(kim, "AUTHOR", A)
    with pytest.raises(ValidationFailedError) as e:
        put_access(admin, kim, access((A, ["AUTHOR"], [c("notes.review")])))
    assert e.value.fields["grants"] == PERSON_CONFLICT


def test_access_put_conflict_two_roles(make_user):
    from apps.core.errors import ValidationFailedError

    admin, kim = make_user(admin=True), make_user()
    with pytest.raises(ValidationFailedError) as e:
        put_access(admin, kim, access((A, ["AUTHOR", "APPROVER"], [])))
    assert e.value.fields["grants"] == PERSON_CONFLICT


def test_allow_and_deny_same_key_rejected(make_user):
    from apps.core.errors import ValidationFailedError

    admin, kim = make_user(admin=True), make_user()
    with pytest.raises(ValidationFailedError):
        put_access(admin, kim, access((A, [], [c("notes.read"), c("notes.read", "DENY")])))


def test_access_rejects_bad_roles_and_shapes(make_user):
    from apps.core.errors import ValidationFailedError

    admin, kim = make_user(admin=True), make_user()
    for bad in (
        access((A, ["NOPE"], [])),                                   # 없는 역할
        access((A, ["MANAGER"], [])),                                # 시스템 역할을 프로젝트에
        access(system_roles=["AUTHOR"]),                             # 프로젝트 역할을 시스템에
        access((A, [], [c("notes.read", "MAYBE")])),                 # effect 오류
        {"projects": [{"project_id": "not-a-uuid", "roles": [], "custom": []}]},
        {"collections": [{"collection_id": str(B), "custom": [c("notes.read")]}]},  # 묶음 범위가 아닌 기능
        {"projects": "x"},
    ):
        with pytest.raises(ValidationFailedError):
            put_access(admin, kim, bad)


def test_deny_outlives_role_change(make_user):
    from apps.authorization.roles import replace_role
    from apps.authorization.services import authorize
    from apps.core.errors import PermissionDeniedError
    from tests.conftest import meta

    admin, kim = make_user(admin=True), make_user()
    put_access(admin, kim, access((A, ["APPROVER"], [c("exports.create", "DENY")])))
    replace_role(actor_for(admin), "APPROVER", lines("APPROVER", "exports.create"), 1, meta())
    with pytest.raises(PermissionDeniedError):
        authorize(actor_for(kim), "exports.create", proj(A))
    authorize(actor_for(kim), "notes.review", proj(A))


def test_project_manager_delegation_for_roles(make_user):
    from apps.authorization.services import assign_role
    from apps.core.errors import PermissionDeniedError

    mgr, kim = make_user(), make_user()
    give(mgr, g("permissions.manage"), g("notes.read"))
    with pytest.raises(PermissionDeniedError) as e:
        put_access(mgr, kim, access((A, ["AUTHOR"], [])))  # notes.create 미보유
    assert e.value.message == OUTSIDE
    assign_role(mgr, "AUTHOR", A)
    put_access(mgr, kim, access((A, ["AUTHOR"], [])))
    for bad in (
        access((A, ["APPROVER"], [])),                          # notes.review 미보유
        access((A, ["AUTHOR"], []), system_roles=["MANAGER"]),  # 시스템 역할
        access((B, ["AUTHOR"], []), (A, ["AUTHOR"], [])),       # 관리하지 않는 프로젝트
    ):
        with pytest.raises(PermissionDeniedError):
            put_access(mgr, kim, bad)


def test_outside_scope_rows_untouched(make_user):
    from apps.authorization.access import user_access
    from apps.authorization.models import PermissionGrant, RoleAssignment
    from apps.authorization.services import assign_role

    mgr, kim = make_user(), make_user()
    give(mgr, g("permissions.manage"), g("notes.read"))
    assign_role(kim, "AUTHOR", B)
    give(kim, g("notes.read", scope_id=B))
    put_access(mgr, kim, {"system": {"roles": [], "custom": []}, "projects": []})
    assert RoleAssignment.objects.filter(user=kim, role_id="AUTHOR", scope_id=B).exists()
    assert PermissionGrant.objects.filter(user=kim, scope_id=B).count() == 1
    assert user_access(actor_for(mgr), kim.id)["outside_scope_count"] == 2


def test_access_epoch_conflict(make_user):
    from apps.authorization.access import replace_access
    from apps.core.errors import DomainError
    from tests.conftest import meta
    from tests.security.test_permissions import code_of

    admin, kim = make_user(admin=True), make_user()
    with pytest.raises(DomainError) as e:
        replace_access(actor_for(admin), kim.id, access(), 99, meta())
    assert code_of(e) == "STATE_CONFLICT"


def test_preview_access_diff_is_effective_based(make_user):
    from apps.authorization.access import preview_access
    from apps.authorization.models import RoleAssignment
    from apps.authorization.services import grant_default_user

    admin, kim = make_user(admin=True), make_user()
    grant_default_user(kim)
    r = preview_access(actor_for(admin), kim.id, access((A, ["AUTHOR"], []), system_roles=["DEFAULT_USER"]))
    assert {"action": "notes.create", "scope_type": "PROJECT", "scope_id": str(A), "ownership": "ANY"} in r["added"]
    assert r["removed"] == []
    assert {"action": "catalog.read", "scope_type": "SYSTEM", "scope_id": None, "ownership": "ANY"} in r["effective"]
    assert not RoleAssignment.objects.filter(user=kim, role_id="AUTHOR").exists()


def test_old_permission_api_is_gone(api, make_user):
    kim = make_user("boss", admin=True)
    a = api()
    a.login("boss")
    assert a.get(f"/api/v1/users/{kim.id}/permission-grants").status_code == 404
    assert a.post("/api/v1/permissions/preview", {"user_id": str(kim.id), "grants": []}).status_code == 404


def test_access_api_put_and_preview(api, make_user):
    make_user("boss", admin=True)
    kim = make_user("kim")
    a = api()
    a.login("boss")
    path = f"/api/v1/users/{kim.id}/access"
    body = access((A, ["AUTHOR"], []))
    preview = a.post(f"{path}/preview", body)
    assert preview.status_code == 200 and preview.json()["data"]["removed"] == []
    res = a.put(path, {**body, "expected_authz_epoch": 0, "reason": "합류"}, key="k1")
    assert res.json() == {"data": {"resource_id": str(kim.id), "version": 1, "replayed": False}, "meta": {}}
