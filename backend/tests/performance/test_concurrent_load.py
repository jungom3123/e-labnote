"""T15 — NFR-005 / AT-053. 동시 사용자 10명이 저장·검색을 반복할 때 p95·오류율을 실제로 잰다(PostgreSQL 전용).

측정 환경: 로컬 개발 PC, 서비스 계층 직접 호출(HTTP·네트워크 제외), 내장 PostgreSQL. 목표는 PRD '제안 목표'.
"""
import statistics
import threading
import time

import pytest
from django.db import connection

from tests.concurrency.test_draft_conflicts import pg_only
from tests.conftest import actor_for, meta

USERS, ROUNDS = 10, 15


@pg_only
@pytest.mark.django_db(transaction=True)
def test_ten_concurrent_users_save_and_search(make_user, capsys):
    from apps.authorization.models import PermissionGrant
    from apps.notes.contracts import DraftCreateInput
    from apps.notes.services import create_note, save_draft
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records

    admin = make_user("admin", admin=True)
    project = create_project(actor_for(admin), ProjectInput("LOAD", "부하"), meta())
    users = []
    for i in range(USERS):
        u = make_user(f"u{i}")
        for a, own in (("notes.create", "ANY"), ("notes.edit", "SELF"), ("notes.draft.read", "SELF"), ("notes.read", "ANY")):
            PermissionGrant.objects.create(user=u, action=a, scope_type="PROJECT", scope_id=project, ownership=own)
        users.append(u)

    saves, searches, errors = [], [], []
    barrier = threading.Barrier(USERS)

    def worker(u):
        try:
            actor = actor_for(u)
            v = create_note(actor, DraftCreateInput(project_id=project), meta())
            barrier.wait()
            for r in range(ROUNDS):
                t = time.perf_counter()
                v = save_draft(actor, v.note_id, {"title": f"부하 {u.login_name} {r}", "result_summary": f"점도 측정 {r}"}, v.etag, meta())
                saves.append(time.perf_counter() - t)
                t = time.perf_counter()
                search_records(actor, SearchQuery(q="점도"))
                searches.append(time.perf_counter() - t)
        except Exception as e:  # noqa: BLE001
            errors.append(repr(e))
        finally:
            connection.close()

    threads = [threading.Thread(target=worker, args=(u,)) for u in users]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    def p95(xs):
        return statistics.quantiles(xs, n=20)[18]

    total = USERS * ROUNDS
    report = (f"[동시 {USERS}명 × {ROUNDS}회 · {connection.vendor}] 저장 p95 {p95(saves) * 1000:.0f} ms, "
              f"검색 p95 {p95(searches) * 1000:.0f} ms, 오류 {len(errors)}/{total * 2}")
    with capsys.disabled():
        print("\n" + report)
    assert not errors, errors
    assert p95(saves) < 1.0 and p95(searches) < 2.0, report
