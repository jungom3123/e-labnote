"""T30 — catalog 0006 이전 백업 세트를 현재 스키마로 복원하는 변환과 PostgreSQL 순서 재설정."""
import pytest

pytestmark = pytest.mark.django_db


def legacy_records():
    return [
        {"model": "catalog.experiment", "pk": "e1", "fields": {"project": "p", "code": "0077", "title": "옛", "registration_status": "REGISTERED"}},
        {"model": "catalog.experiment", "pk": "e2", "fields": {"project": "p", "code": "E2", "title": "수행 없음", "registration_status": "REGISTERED"}},
        {"model": "catalog.executionrecord", "pk": "r2", "fields": {"experiment": "e1", "executed_date": "2026-10-02", "formulation_version": "v1"}},
        {"model": "catalog.executionrecord", "pk": "r1", "fields": {"experiment": "e1", "executed_date": "2026-10-01", "formulation_version": None}},
        {"model": "catalog.executionrecord", "pk": "r3", "fields": {"experiment": "e1", "executed_date": "2026-10-02", "formulation_version": "v2"}},
    ]


def test_legacy_experiment_records_are_converted():
    from apps.operations.backup import _upgrade_legacy_experiments

    out = _upgrade_legacy_experiments(legacy_records())
    exps = {r["pk"]: r["fields"] for r in out if r["model"] == "catalog.experiment"}
    assert all(f["status"] == "SUBMITTED" and "registration_status" not in f for f in exps.values())
    assert exps["e1"]["run_seq"] == 3 and "run_seq" not in exps["e2"]
    runs = {r["pk"]: r["fields"]["run_no"] for r in out if r["model"] == "catalog.executionrecord"}
    assert runs == {"r1": 1, "r2": 2, "r3": 3}  # (수행일, pk) 순
    links = [r["fields"] for r in out if r["model"] == "catalog.executionformulation"]
    assert sorted((l["execution"], l["slot_id"], l["formulation_version"]) for l in links) == [("r2", "s1", "v1"), ("r3", "s1", "v2")]


def test_new_schema_records_are_left_alone():
    from apps.operations.backup import _upgrade_legacy_experiments

    recs = [{"model": "catalog.experiment", "pk": "e", "fields": {"status": "DRAFT"}}]
    assert _upgrade_legacy_experiments(recs) == recs


@pytest.mark.skipif("__import__('django').db.connection.vendor != 'postgresql'", reason="PostgreSQL 전용(ELN_TEST_PG=1)")
def test_sequences_are_reset_after_explicit_pk_restore():
    from django.contrib.auth.models import Group

    from apps.operations.backup import reset_sequences

    Group.objects.create(id=5000, name="복원된 행")  # 명시한 기본키로 넣으면 순서는 그대로다
    reset_sequences()
    assert Group.objects.create(name="복원 뒤 첫 쓰기").id > 5000
