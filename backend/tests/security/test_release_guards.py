"""T15 — 출시 차단 조건: 범위 밖·미구현 기능 없음(AT-048, 출시 체크리스트), 로그·캐시 보호(AT-054)."""
import logging

import pytest
from django.urls import get_resolver

from tests.conftest import TEST_PASSWORD, actor_for, meta

pytestmark = pytest.mark.django_db


def _all_routes():
    def walk(patterns, prefix=""):
        for p in patterns:
            if hasattr(p, "url_patterns"):
                yield from walk(p.url_patterns, prefix + str(p.pattern))
            else:
                yield prefix + str(p.pattern)

    return list(walk(get_resolver().url_patterns))


def test_out_of_scope_and_p1_features_have_no_api():
    routes = " ".join(_all_routes())
    # 외부 공유·외부 시점인증·재고·보관 위치(범위 밖), 불러오기·복제·집계·추출 삽입(P1 미구현)
    for banned in ("share", "tsa", "timestamp", "inventory", "stock", "location", "imports", "copies", "analytics",
                   "insert-extraction", "extractions"):
        assert banned not in routes, banned


def test_p1_action_codes_are_not_in_catalog():
    from apps.authorization.policy import CATALOG

    assert "notes.import" not in CATALOG


def test_api_responses_are_not_cacheable_by_default(api, make_user):
    make_user("kim")
    a = api()
    a.login("kim")
    for path in ("/api/v1/me", "/api/v1/projects", "/api/v1/me/capabilities"):
        res = a.get(path)
        assert "no-store" in res["Cache-Control"] and "private" in res["Cache-Control"], path


def test_logs_do_not_contain_passwords_tokens_or_note_body(api, make_user, caplog):
    from apps.notes.contracts import DraftCreateInput
    from apps.notes.services import create_note, save_draft
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    admin = make_user("admin", admin=True)
    caplog.set_level(logging.DEBUG)
    a = api()
    a.login("admin", "wrong-" + TEST_PASSWORD)
    a.login("admin")
    a.post("/api/v1/auth/reauthenticate", {"password": TEST_PASSWORD})
    p = create_project(actor_for(admin), ProjectInput("P", "p"), meta())
    v = create_note(actor_for(admin), DraftCreateInput(project_id=p), meta())
    save_draft(actor_for(admin), v.note_id, {"result_summary": "기밀 연구 본문 문장"}, v.etag, meta())
    text = caplog.text + "".join(str(r.args) for r in caplog.records)
    for secret in (TEST_PASSWORD, "기밀 연구 본문", a.csrf):
        assert secret not in text


def test_audit_events_never_store_body_text(make_user):
    from apps.audit.models import AuditEvent
    from apps.notes.contracts import DraftCreateInput
    from apps.notes.services import create_note, save_draft
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    admin = make_user("admin", admin=True)
    p = create_project(actor_for(admin), ProjectInput("P", "p"), meta())
    v = create_note(actor_for(admin), DraftCreateInput(project_id=p), meta())
    save_draft(actor_for(admin), v.note_id, {"result_summary": "감사기록에 남으면 안 되는 본문"}, v.etag, meta())
    for e in AuditEvent.objects.all():
        assert "감사기록에 남으면" not in f"{e.before_ref}{e.after_ref}{e.reason}"
