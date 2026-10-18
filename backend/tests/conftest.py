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
        if csrf and self.csrf is None:
            self.client.get("/api/v1/auth/csrf")
            self.csrf = self.client.cookies["csrftoken"].value
        headers = {}
        if csrf:
            headers["HTTP_X_CSRFTOKEN"] = self.csrf
        if key:
            headers["HTTP_IDEMPOTENCY_KEY"] = key
        return self.client.post(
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
        u = User(
            login_name=login_name or f"user-{uuid.uuid4().hex[:8]}",
            display_name="합성 사용자",
            is_system_admin=admin,
        )
        u.set_password(password)
        u.save()
        return u

    return make


@pytest.fixture(autouse=True)
def _clear_cache():
    from django.core.cache import cache

    cache.clear()
