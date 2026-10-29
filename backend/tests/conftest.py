import json
import uuid

import pytest
from django.test import Client

# 합성 시험 데이터만 사용한다. 실제 계정·암호 아님.
TEST_PASSWORD = "synthetic-Pass-1234"


class Api:
    """CSRF를 실제로 검사하는 세션 클라이언트."""

    def __init__(self):
        self.client = Client(enforce_csrf_checks=True)
        self.csrf = None

    def get(self, path):
        return self.client.get(path)

    def post(self, path, body=None, *, csrf=True, key=None):
        return self.send("post", path, body, csrf=csrf, key=key)

    def put(self, path, body=None, *, csrf=True, key=None):
        return self.send("put", path, body, csrf=csrf, key=key)

    def patch(self, path, body=None, *, csrf=True, key=None, headers=None):
        return self.send("patch", path, body, csrf=csrf, key=key, headers=headers)

    def delete(self, path, *, csrf=True, key=None):
        return self.send("delete", path, None, csrf=csrf, key=key)

    def send(self, method, path, body=None, *, csrf=True, key=None, headers=None):
        if csrf and self.csrf is None:
            self.client.get("/api/v1/auth/csrf")
            self.csrf = self.client.cookies["csrftoken"].value
        headers = dict(headers or {})
        if csrf:
            headers["HTTP_X_CSRFTOKEN"] = self.csrf
        if key:
            headers["HTTP_IDEMPOTENCY_KEY"] = key
        return getattr(self.client, method)(
            path, json.dumps(body or {}), content_type="application/json", **headers
        )

    def login(self, login_name, password=TEST_PASSWORD):
        res = self.post("/api/v1/auth/login", {"login_name": login_name, "password": password})
        # 로그인 후 CSRF 토큰이 회전한다.
        self.csrf = self.client.cookies["csrftoken"].value
        return res


@pytest.fixture
def api():
    return Api


@pytest.fixture
def make_user(db):
    from apps.accounts.models import User

    def make(login_name=None, *, admin=False, password=TEST_PASSWORD):
        u = User(login_name=login_name or f"user-{uuid.uuid4().hex[:8]}", display_name="합성 사용자")
        u.set_password(password)
        u.save()
        if admin:
            from apps.authorization.services import grant_bootstrap_admin

            grant_bootstrap_admin(u)
        return u

    return make


@pytest.fixture(autouse=True)
def _clear_cache():
    from django.core.cache import cache

    cache.clear()


@pytest.fixture(autouse=True)
def ensure_roles(request):
    """시작 역할은 0004 이관이 만든다. transaction=True 시험의 flush 뒤에는 다시 채운다.
    django_db 표시가 없는 시험은 DB 접근 금지를 유지한다."""
    if request.node.get_closest_marker("django_db") is None:
        return
    request.getfixturevalue("db")
    from apps.authorization.models import Role, RoleGrant
    from apps.authorization.seed import seed_roles

    if not Role.objects.exists():
        seed_roles(Role, RoleGrant)


def actor_for(user):
    from apps.core.contracts import ActorContext, SessionMode

    user.refresh_from_db()
    return ActorContext(user_id=user.id, session_id="test", mode=SessionMode.WORKSPACE, authz_epoch=user.authz_epoch)


def grant_author(user, project_id):
    """프로젝트 생성자는 Author를 자동으로 받지 않는다(A-47). 노트를 쓰는 시험은 Author 묶음을 명시적으로 준다.
    역할 분리 검사(A-28)를 거치지 않으므로 같은 사용자·프로젝트에 Approver를 주는 시험에는 쓰지 않는다."""
    from apps.authorization.services import assign_role

    assign_role(user, "AUTHOR", project_id)


def meta(key=None, reason="시험"):
    from apps.core.contracts import CommandMeta

    return CommandMeta(request_id="test", idempotency_key=key or uuid.uuid4().hex, reason=reason)
