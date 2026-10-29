"""T28 — 역할 DB 저장·실제 권한 계산(역할 ∪ ALLOW − DENY)·0004 이관 (설계 §4, §5)."""
import importlib

import pytest

from tests.conftest import actor_for
from tests.security.test_permissions import A, B, g, give, proj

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

    importlib.import_module("apps.authorization.migrations.0004_roles").forward(django.apps.apps, None)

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


def test_old_grant_api_still_separates_role_author_from_review(make_user):
    from apps.authorization.services import assign_role, replace_grants
    from apps.core.errors import ValidationFailedError
    from tests.conftest import meta

    admin, u = make_user(admin=True), make_user()
    assign_role(u, "AUTHOR", A)
    with pytest.raises(ValidationFailedError):
        replace_grants(actor_for(admin), u.id, [g("notes.review")], actor_for(u).authz_epoch, meta())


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
    res = a.get("/api/v1/roles")
    assert res.status_code == 403 and res.json()["error"]["code"] == "MODE_RESTRICTED"
