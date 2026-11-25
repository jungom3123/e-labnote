import json
import random
import string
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

    def make(login_name=None, *, admin=False, approver=False, password=TEST_PASSWORD, initials=None):
        # 이니셜이 없으면 보고서를 만들 수 없다(A-84) — 기본은 겹치지 않는 임의 이니셜
        u = User(login_name=login_name or f"user-{uuid.uuid4().hex[:8]}", display_name="합성 사용자",
                 initials=initials if initials is not None else "".join(random.choices(string.ascii_uppercase, k=5)))
        u.set_password(password)
        u.save()
        from apps.authorization.services import grant_default_author

        grant_default_author(u)  # 운영과 같게 Author로 시작
        if approver:  # Author와 Approver는 배타 — Approver 전용 사용자
            from apps.authorization.models import PermissionGrant

            PermissionGrant.objects.filter(user=u, action="role.author").delete()
            PermissionGrant.objects.create(user=u, action="role.approver", scope_type="SYSTEM", ownership="ANY")
        if admin:
            from apps.authorization.services import grant_bootstrap_admin

            grant_bootstrap_admin(u)
        return u

    return make


@pytest.fixture(autouse=True)
def _clear_cache():
    from django.core.cache import cache

    cache.clear()


def actor_for(user):
    from apps.core.contracts import ActorContext, SessionMode

    user.refresh_from_db()
    return ActorContext(user_id=user.id, session_id="test", mode=SessionMode.WORKSPACE, authz_epoch=user.authz_epoch)


def grant_author(user, project_id):
    """시스템 Author 역할을 준다(O-23, project_id는 호출부 호환용으로 무시)."""
    from apps.authorization.models import PermissionGrant

    PermissionGrant.objects.get_or_create(
        user=user, action="role.author", scope_type="SYSTEM", ownership="ANY"
    )


def new_ticket(user, project_id, title="작업", **data):
    """시험용 티켓: 프로젝트의 '시험 업무' 세부 업무 아래, 대표 담당자는 만든 사람(A-222·A-223)."""
    from apps.tickets import areas, services
    from apps.tickets.models import WorkArea

    area = WorkArea.objects.filter(project_id=project_id, name="시험 업무", deleted_at=None).first()
    area_id = str(area.id) if area else areas.create_area(actor_for(user), {"project_id": str(project_id), "name": "시험 업무"}, meta())["id"]
    body = {"work_area_id": area_id, "title": title, "assignee_id": str(user.id), **data}
    return services.create_ticket(actor_for(user), body, meta())


def meta(key=None, reason="시험"):
    from apps.core.contracts import CommandMeta

    return CommandMeta(request_id="test", idempotency_key=key or uuid.uuid4().hex, reason=reason)


def new_experiment(user, project, *, submit=True, **data):
    """실험 하나를 만든다(번호는 서버가 붙임). 기본은 제출까지 해서 모두에게 보이게 한다. 반환: 실험 ID."""
    from apps.catalog import experiments

    a = actor_for(user)
    eid = experiments.register_experiment(a, {"project_id": str(project), **data}, meta())
    if submit:
        experiments.submit_experiment(a, eid, 0, meta())
    return eid


def ensure_item(actor, name, unit="", kind="NUMBER"):
    """레거시 POST /measurement-results가 쓸 측정 항목을 먼저 만든다(항목이 없으면 422). 이미 있으면 그대로."""
    from apps.core.validation import item_key
    from apps.measurements import services
    from apps.measurements.models import MeasurementItem

    if not MeasurementItem.objects.filter(key=item_key(name, unit)).exists():
        services.create_item(actor, {"name": name, "unit": unit, "kind": kind}, meta())
