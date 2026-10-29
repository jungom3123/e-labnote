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
