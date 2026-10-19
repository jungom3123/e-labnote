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


# ---- 제품화: 관리자 재설정 링크·본인 암호 변경·사용자 목록 상태 ----

def test_admin_issues_reset_link_and_list_shows_state(api, make_user):
    from apps.audit.models import AuditEvent

    make_user("admin", admin=True)
    kim = make_user("kim")
    admin = api()
    admin.login("admin")
    api().post("/api/v1/auth/password-reset/request", {"login_name": "kim"})
    row = next(u for u in admin.get("/api/v1/users").json()["data"] if u["login_name"] == "kim")
    assert row["password_set"] is True and row["reset_requested_at"]

    res = admin.post(f"/api/v1/users/{kim.id}/password-link", {}, key="pl-1")
    assert res.status_code == 201
    link = res.json()["data"]
    assert set(link) == {"uid", "token"}
    assert AuditEvent.objects.filter(action="user.password_link_issued", resource_id=kim.id).exists()
    assert "token" not in str(AuditEvent.objects.filter(resource_id=kim.id).values_list("after_ref", flat=True))
    assert api().post("/api/v1/auth/password-reset/complete", {**link, "new_password": "synthetic-Reset-7777"}).status_code == 204
    assert api().login("kim", "synthetic-Reset-7777").status_code == 200
    row = next(u for u in admin.get("/api/v1/users").json()["data"] if u["login_name"] == "kim")
    assert row["reset_requested_at"] is None  # 재설정 뒤에는 요청 표시가 사라진다


def test_reset_link_needs_user_admin_and_active_user(api, make_user):
    make_user("admin", admin=True)
    kim, lee = make_user("kim"), make_user("lee")
    a = api()
    a.login("kim")
    assert a.post(f"/api/v1/users/{lee.id}/password-link", {}, key="pl-2").status_code == 403
    admin = api()
    admin.login("admin")
    admin.post(f"/api/v1/users/{lee.id}/deactivate", {"reason": "퇴사"}, key="pl-3")
    assert admin.post(f"/api/v1/users/{lee.id}/password-link", {}, key="pl-4").status_code == 422


def test_user_changes_own_password_with_current_password(api, make_user):
    from apps.audit.models import AuditEvent
    from tests.conftest import TEST_PASSWORD

    kim = make_user("kim")
    a = api()
    a.login("kim")
    other = api()
    other.login("kim")
    bad = a.post("/api/v1/me/password", {"current_password": "wrong", "new_password": "synthetic-Mine-4321"})
    assert bad.status_code == 422 and "current_password" in bad.json()["error"]["fields"]
    weak = a.post("/api/v1/me/password", {"current_password": TEST_PASSWORD, "new_password": "1234"})
    assert weak.status_code == 422 and "new_password" in weak.json()["error"]["fields"]
    assert a.post("/api/v1/me/password", {"current_password": TEST_PASSWORD, "new_password": "synthetic-Mine-4321"}).status_code == 204
    assert a.get("/api/v1/me").status_code == 200  # 바꾼 세션은 유지
    assert other.get("/api/v1/me").status_code == 403  # 다른 세션은 끊긴다
    assert api().login("kim", "synthetic-Mine-4321").status_code == 200
    assert AuditEvent.objects.filter(action="auth.password_changed", resource_id=kim.id).exists()
