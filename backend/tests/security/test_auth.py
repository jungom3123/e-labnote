"""T01 — FR-001, NFR-002 / AT-001~004."""
import pytest

pytestmark = pytest.mark.django_db


def error_code(res):
    return res.json()["error"]["code"]


def test_wrong_password_rejected_without_revealing_account(api, make_user):
    make_user("kim")
    wrong = api().login("kim", "wrong-password")
    missing = api().login("nobody", "wrong-password")
    assert wrong.status_code == missing.status_code == 403
    assert error_code(wrong) == error_code(missing) == "AUTHENTICATION_FAILED"
    assert wrong.json()["error"]["message"] == missing.json()["error"]["message"]
    assert "request_id" in wrong.json()["error"]


def test_login_requires_csrf(api, make_user):
    make_user("kim")
    res = api().post(
        "/api/v1/auth/login", {"login_name": "kim", "password": "x"}, csrf=False
    )
    assert res.status_code == 403
    assert error_code(res) == "CSRF_FAILED"


def test_logout_revokes_session(api, make_user):
    make_user("kim")
    a = api()
    assert a.login("kim").status_code == 200
    me = a.get("/api/v1/me").json()["data"]
    assert me["login_name"] == "kim" and me["mode"] == "WORKSPACE"
    assert a.post("/api/v1/auth/logout").status_code == 204
    res = a.get("/api/v1/me")
    assert res.status_code == 403
    assert error_code(res) == "AUTHENTICATION_REQUIRED"


def test_change_request_requires_csrf_when_logged_in(api, make_user):
    make_user("kim")
    a = api()
    a.login("kim")
    res = a.post("/api/v1/auth/logout", csrf=False)
    assert res.status_code == 403
    assert error_code(res) == "CSRF_FAILED"


def test_deactivation_blocks_existing_session_and_login(api, make_user):
    make_user("admin", admin=True)
    target = make_user("kim")
    victim = api()
    victim.login("kim")
    admin = api()
    admin.login("admin")

    res = admin.post(f"/api/v1/users/{target.id}/deactivate", {"reason": "퇴사"}, key="k1")
    assert res.status_code == 200

    assert victim.get("/api/v1/me").status_code == 403
    assert error_code(api().login("kim")) == "AUTHENTICATION_FAILED"


def test_deactivation_preserves_past_actor_references(api, make_user):
    from apps.audit.models import AuditEvent

    make_user("admin", admin=True)
    target = make_user("kim")
    api().login("kim")  # auth.login 감사 이벤트 생성
    admin = api()
    admin.login("admin")
    admin.post(f"/api/v1/users/{target.id}/deactivate", {"reason": "퇴사"}, key="k1")

    target.refresh_from_db()
    assert target.is_active is False
    event = AuditEvent.objects.get(actor=target, action="auth.login")
    assert event.actor.login_name == "kim"
    assert AuditEvent.objects.filter(
        action="user.deactivated", resource_id=target.id, reason="퇴사"
    ).exists()


def test_deactivate_is_idempotent_and_rejects_mismatched_retry(api, make_user):
    from apps.audit.models import AuditEvent

    make_user("admin", admin=True)
    target = make_user("kim")
    admin = api()
    admin.login("admin")
    path = f"/api/v1/users/{target.id}/deactivate"

    first = admin.post(path, {"reason": "퇴사"}, key="k1").json()["data"]
    again = admin.post(path, {"reason": "퇴사"}, key="k1").json()["data"]
    assert first["replayed"] is False and again["replayed"] is True
    assert first["version"] == again["version"]
    assert AuditEvent.objects.filter(action="user.deactivated").count() == 1

    clash = admin.post(path, {"reason": "다른 사유"}, key="k1")
    assert clash.status_code == 409
    assert error_code(clash) == "IDEMPOTENCY_MISMATCH"


def test_cannot_deactivate_last_system_admin(api, make_user):
    """본인 비활성화는 따로 막혀 있으므로, 사용자 관리만 가진 담당이 유일한 시스템 관리자를 비활성화하려는 경우로 시험한다."""
    from tests.security.test_permissions import g, give

    admin = make_user("admin", admin=True)
    ops = make_user("ops")
    give(ops, g("users.manage", "SYSTEM", None))
    a = api()
    a.login("ops")
    res = a.post(f"/api/v1/users/{admin.id}/deactivate", {"reason": "x"}, key="k1")
    assert res.status_code == 409
    assert error_code(res) == "STATE_CONFLICT"
    admin.refresh_from_db()
    assert admin.is_active is True


def test_deactivating_non_admin_never_hits_admin_check(api, make_user):
    """시스템에 전체 관리자가 없어도(구 데이터·복구) 관리자가 아닌 대상은 비활성화된다."""
    from tests.security.test_permissions import g, give

    clerk = make_user("clerk")
    plain = make_user("plain")
    give(clerk, g("users.manage", "SYSTEM", None))
    a = api()
    a.login("clerk")
    res = a.post(f"/api/v1/users/{plain.id}/deactivate", {"reason": "x"}, key="k1")
    assert res.status_code == 200
    plain.refresh_from_db()
    assert plain.is_active is False


def test_command_requires_idempotency_key(api, make_user):
    make_user("admin", admin=True)
    target = make_user("kim")
    admin = api()
    admin.login("admin")
    res = admin.post(f"/api/v1/users/{target.id}/deactivate", {"reason": "퇴사"})
    assert res.status_code == 400
    assert error_code(res) == "INVALID_REQUEST"


def test_non_admin_cannot_manage_users(api, make_user):
    make_user("kim")
    other = make_user("lee")
    a = api()
    a.login("kim")
    res = a.post(f"/api/v1/users/{other.id}/deactivate", {"reason": "x"}, key="k1")
    assert res.status_code == 403
    assert error_code(res) == "PERMISSION_DENIED"
    res = a.post("/api/v1/users", {"login_name": "new", "display_name": "신규"}, key="k2")
    assert res.status_code == 403


def test_setup_token_is_one_time(api, make_user):
    make_user("admin", admin=True)
    admin = api()
    admin.login("admin")
    res = admin.post("/api/v1/users", {"login_name": "park", "display_name": "박"}, key="k1")
    assert res.status_code == 201
    setup = res.json()["data"]["setup"]

    # 설정 전에는 로그인 불가
    assert api().login("park", "").status_code == 403

    body = {**setup, "new_password": "synthetic-New-5678"}
    done = api().post("/api/v1/auth/password-reset/complete", body)
    assert done.status_code == 204
    assert api().login("park", "synthetic-New-5678").status_code == 200

    reuse = api().post("/api/v1/auth/password-reset/complete", {**setup, "new_password": "synthetic-Other-9999"})
    assert reuse.status_code == 400
    assert error_code(reuse) == "INVALID_TOKEN"


def test_setup_token_rejected_after_deactivation(api, make_user):
    make_user("admin", admin=True)
    admin = api()
    admin.login("admin")
    data = admin.post("/api/v1/users", {"login_name": "park", "display_name": "박"}, key="k1").json()["data"]
    admin.post(f"/api/v1/users/{data['id']}/deactivate", {"reason": "발급 취소"}, key="k2")

    res = api().post(
        "/api/v1/auth/password-reset/complete", {**data["setup"], "new_password": "synthetic-New-5678"}
    )
    assert res.status_code == 400
    assert error_code(res) == "INVALID_TOKEN"


def test_reset_request_does_not_reveal_account(api, make_user):
    make_user("kim")
    known = api().post("/api/v1/auth/password-reset/request", {"login_name": "kim"})
    unknown = api().post("/api/v1/auth/password-reset/request", {"login_name": "nobody"})
    assert known.status_code == unknown.status_code == 202
    assert known.content == unknown.content


def test_password_change_revokes_existing_sessions(api, make_user):
    from apps.accounts.services import issue_password_token

    user = make_user("kim")
    a = api()
    a.login("kim")
    user.refresh_from_db()  # 로그인으로 바뀐 last_login 반영
    token = issue_password_token(user)
    res = api().post("/api/v1/auth/password-reset/complete", {**token, "new_password": "synthetic-New-5678"})
    assert res.status_code == 204
    assert a.get("/api/v1/me").status_code == 403


def test_repeated_login_failures_are_rate_limited(api, make_user):
    make_user("kim")
    for _ in range(5):
        api().login("kim", "wrong")
    res = api().login("kim")  # 올바른 암호도 잠시 거부
    assert res.status_code == 429
    assert error_code(res) == "RATE_LIMITED"


def test_audit_events_are_append_only(make_user):
    from apps.audit.models import AuditEvent

    user = make_user("kim")
    event = AuditEvent.objects.create(
        actor=user, action="auth.login", resource_type="user", resource_id=user.id, request_id="r"
    )
    event.reason = "변조"
    with pytest.raises(PermissionError):
        event.save()
    with pytest.raises(PermissionError):
        event.delete()


# ---- T26: Manager 발급 일회용 재설정 링크 (A-39) ----

def notifications_of(user, kind):
    from apps.notifications.services import list_notifications
    from tests.conftest import actor_for

    return [n for n in list_notifications(actor_for(user)) if n["kind"] == kind]


def issue_link(admin_api, user, key="k1"):
    return admin_api.post(f"/api/v1/users/{user.id}/password-reset-link", {}, key=key)


def test_reset_request_notifies_user_managers_once_per_day(api, make_user):
    admin = make_user("admin", admin=True)
    kim, lee = make_user("kim"), make_user("lee")
    for _ in range(2):
        assert api().post("/api/v1/auth/password-reset/request", {"login_name": "kim"}).status_code == 202
    got = notifications_of(admin, "PASSWORD_RESET_REQUESTED")
    assert len(got) == 1
    assert got[0]["target_id"] == str(kim.id) and got[0]["subject"] == "합성 사용자 (kim)" and got[0]["state"] == "ACTION_NEEDED"
    assert notifications_of(lee, "PASSWORD_RESET_REQUESTED") == []
    api().post("/api/v1/auth/password-reset/request", {"login_name": "nobody"})
    assert len(notifications_of(admin, "PASSWORD_RESET_REQUESTED")) == 1


def test_reset_request_is_rate_limited_per_ip(api, make_user):
    make_user("kim")
    for name in ("kim", "nobody", "kim", "nobody", "kim"):
        assert api().post("/api/v1/auth/password-reset/request", {"login_name": name}).status_code == 202
    for name in ("nobody", "kim"):
        res = api().post("/api/v1/auth/password-reset/request", {"login_name": name})
        assert res.status_code == 429 and error_code(res) == "RATE_LIMITED"


def test_manager_issues_one_time_reset_link(api, make_user):
    make_user("admin", admin=True)
    kim = make_user("kim")
    admin = api()
    admin.login("admin")
    res = issue_link(admin, kim)
    assert res.status_code == 201 and "no-store" in res["Cache-Control"]
    data = res.json()["data"]
    assert data["uid"] and data["token"] and data["expires_in_seconds"] == 86400
    body = {"uid": data["uid"], "token": data["token"]}
    done = api().post("/api/v1/auth/password-reset/complete", {**body, "new_password": "synthetic-New-5678"})
    assert done.status_code == 204
    assert api().login("kim", "synthetic-New-5678").status_code == 200
    again = api().post("/api/v1/auth/password-reset/complete", {**body, "new_password": "synthetic-Other-9999"})
    assert again.status_code == 400 and error_code(again) == "INVALID_TOKEN"


def test_reset_link_not_issued_for_inactive_user(api, make_user):
    import uuid

    make_user("admin", admin=True)
    kim = make_user("kim")
    admin = api()
    admin.login("admin")
    admin.post(f"/api/v1/users/{kim.id}/deactivate", {"reason": "퇴사"}, key="k0")
    res = issue_link(admin, kim)
    assert res.status_code == 409 and error_code(res) == "STATE_CONFLICT"
    missing = admin.post(f"/api/v1/users/{uuid.uuid4()}/password-reset-link", {}, key="k2")
    assert missing.status_code == 404 and error_code(missing) == "RESOURCE_NOT_FOUND"


def test_reset_link_requires_users_manage_and_key(api, make_user):
    make_user("admin", admin=True)
    kim = make_user("kim")
    make_user("lee")
    a = api()
    a.login("lee")
    res = issue_link(a, kim)
    assert res.status_code == 403 and error_code(res) == "PERMISSION_DENIED"
    admin = api()
    admin.login("admin")
    res = admin.post(f"/api/v1/users/{kim.id}/password-reset-link", {})
    assert res.status_code == 400 and error_code(res) == "INVALID_REQUEST"


def test_reset_link_audit_has_no_token(api, make_user):
    from apps.audit.models import AuditEvent

    make_user("admin", admin=True)
    kim = make_user("kim")
    admin = api()
    admin.login("admin")
    data = issue_link(admin, kim).json()["data"]
    event = AuditEvent.objects.get(action="user.password_reset_link_issued", resource_id=kim.id)
    for field in ("action", "resource_type", "before_ref", "after_ref", "request_id", "reason"):
        value = getattr(event, field)
        assert data["token"] not in value and data["uid"] not in value


def test_reset_link_needs_permissions_manage_too(api, make_user):
    """users.manage만으로는 남의 계정(더 높은 권한 포함)을 가져갈 링크를 만들 수 없다. 권한을 바꿀 수 있는 사람만 발급한다."""
    from apps.authorization.models import PermissionGrant

    make_user("admin", admin=True)
    kim = make_user("kim")
    clerk = make_user("clerk")
    PermissionGrant.objects.create(user=clerk, action="users.manage", scope_type="SYSTEM")
    a = api()
    a.login("clerk")
    res = issue_link(a, kim)
    assert res.status_code == 403 and error_code(res) == "PERMISSION_DENIED"


def test_reset_request_notifies_only_those_who_can_issue(api, make_user):
    """링크를 발급할 수 없는 사람(users.manage만)은 처리할 수 없는 알림을 받지 않는다."""
    from apps.authorization.models import PermissionGrant
    from apps.notifications.models import Notification

    admin = make_user("admin", admin=True)
    make_user("kim")
    clerk = make_user("clerk")
    PermissionGrant.objects.create(user=clerk, action="users.manage", scope_type="SYSTEM")
    a = api()
    a.post("/api/v1/auth/password-reset/request", {"login_name": "kim"})
    recipients = set(Notification.objects.filter(kind="PASSWORD_RESET_REQUESTED").values_list("recipient_id", flat=True))
    assert recipients == {admin.id}


def test_home_layout_requires_login_and_request_key(api, make_user):
    make_user("kim")
    anon = api()
    got = anon.get("/api/v1/me/home-layout")
    assert got.status_code == 403 and error_code(got) == "AUTHENTICATION_REQUIRED"
    put = anon.put("/api/v1/me/home-layout", {"order": [], "hidden": []}, key="k1")
    assert put.status_code == 403 and error_code(put) == "AUTHENTICATION_REQUIRED"
    anon.login("kim")
    res = anon.put("/api/v1/me/home-layout", {"order": [], "hidden": []})
    assert res.status_code == 400 and error_code(res) == "INVALID_REQUEST"
