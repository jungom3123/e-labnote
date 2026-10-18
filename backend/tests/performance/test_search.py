"""T11 — NFR-005 / AT-037. 1만 건 합성 색인에서 짧은 한국어·부분 번호 검색 시간을 실제로 잰다.

목표값(번호 p95 1초, 본문 p95 2초)은 PRD의 '제안 목표'이며, 측정 환경은 로컬 개발 PC·단일 프로세스다.
"""
import datetime as dt
import statistics
import time
import uuid

import pytest

from tests.conftest import actor_for, meta

pytestmark = pytest.mark.django_db

N = 10_000
WORDS = ["점도", "경화", "합성", "분석", "시료", "결과", "온도", "압력", "수지", "용매"]


@pytest.fixture
def corpus(make_user):
    from apps.authorization.models import PermissionGrant
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project
    from apps.search.models import SearchDocument

    admin = make_user("admin", admin=True)
    project = create_project(actor_for(admin), ProjectInput("PERF", "성능"), meta())
    reader = make_user("reader")
    PermissionGrant.objects.create(user=reader, action="notes.read", scope_type="PROJECT", scope_id=project)
    docs = []
    for i in range(N):
        w = WORDS[i % len(WORDS)]
        docs.append(SearchDocument(
            kind="NOTE", owner_type="note_revision", owner_id=uuid.uuid4(), note_id=uuid.uuid4(), project_id=project,
            is_latest=True, state="FINALIZED", title=f"{w} 기록 {i}", body_text=f"{w} 측정 결과 {i} 반복 본문 " * 5,
            codes=f" PERF-{i:05d} E-{i % 500:04d} ", display_number=f"PERF-{i:05d}", revision_no=1,
            work_date=dt.date(2026, 1, 1) + dt.timedelta(days=i % 300), author_id=admin.id,
        ))
    SearchDocument.objects.bulk_create(docs, batch_size=1000)
    return reader


def _p95(fn, runs=20):
    times = []
    for _ in range(runs):
        t = time.perf_counter()
        fn()
        times.append(time.perf_counter() - t)
    return statistics.quantiles(times, n=20)[18], max(times)


def test_search_latency_on_10k_documents(corpus, capsys):
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records

    actor = actor_for(corpus)
    cases = {
        "번호 정확": ("PERF-04242", 1.0),
        "부분 번호": ("E-004", 1.0),
        "짧은 한국어": ("점도", 2.0),
    }
    report = []
    for label, (q, target) in cases.items():
        res = search_records(actor, SearchQuery(q=q))
        assert res.items, label
        p95, worst = _p95(lambda: search_records(actor, SearchQuery(q=q)))
        report.append(f"{label} '{q}': p95 {p95 * 1000:.0f} ms (최대 {worst * 1000:.0f} ms, 목표 {target:.0f} s)")
        assert p95 < target, report[-1]
    with capsys.disabled():
        from django.db import connection

        print(f"\n[검색 성능 · {connection.vendor} · 문서 {N}건] " + " / ".join(report))
