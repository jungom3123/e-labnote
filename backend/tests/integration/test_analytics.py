"""T19 — FR-024 / AT-068, AT-069: 측정 결과 집계."""
import pytest

from tests.conftest import actor_for, ensure_item, meta, new_experiment
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


@pytest.fixture
def data(world):
    from apps.catalog import services as c

    w = actor_for(world.writer)
    e1 = new_experiment(world.writer, world.project, work_date="2026-10-01", title="점도")
    e2 = new_experiment(world.writer, world.project, work_date="2026-10-02", title="점도2")
    s1 = c.register_sample(w, {"experiment_id": str(e1), "code": "S-1"}, meta())
    s2 = c.register_sample(w, {"experiment_id": str(e2), "code": "S-2"}, meta())

    def m(sample, value, status="MEASURED", unit="cP", method="B형", **extra):
        ensure_item(w, "점도", unit)
        return c.record_measurement(w, {"sample_id": str(sample), "metric_name": "점도", "value": value, "value_status": status,
                                        "unit": unit, "method": method, **extra}, meta())

    ids = [m(s1, "1200"), m(s2, "1200"), m(s2, "", status="NOT_MEASURED")]
    return type("D", (), {"world": world, "ids": ids, "m": m, "s1": s1, "s2": s2})


def agg(d, user=None, **q):
    from apps.analytics.services import aggregate_measurements

    return aggregate_measurements(actor_for(user or d.world.writer), {"project_id": str(d.world.project), "metric_name": "점도", **q})


def test_same_value_from_different_measurements_counts_twice_and_not_measured_is_excluded(data):
    r = agg(data)
    assert [p["value"] for p in r["points"]] == ["1200", "1200"]
    assert {p["result_id"] for p in r["points"]} == {str(i) for i in data.ids[:2]}
    assert r["summary"] == [{"unit": "cP", "count": 2, "min": "1200", "max": "1200", "mean": "1200"}]
    assert r["excluded"] == {"NOT_MEASURED": 1}
    assert r["warnings"] == []


def test_same_origin_result_is_counted_once(data):
    from apps.catalog.models import MeasurementResult

    MeasurementResult.objects.filter(id__in=data.ids[:2]).update(origin_key="raw-file#B3")
    r = agg(data)
    assert len(r["points"]) == 1 and r["summary"][0]["count"] == 1


def test_unit_method_and_condition_mismatch_warn_and_split_units(data):
    data.m(data.s1, "1.3", unit="Pa·s", method="회전형", conditions={"온도": "30 ℃"})
    r = agg(data)
    assert {s["unit"] for s in r["summary"]} == {"cP", "Pa·s"}
    assert set(r["warnings"]) == {"UNIT_MISMATCH", "METHOD_MISMATCH", "CONDITION_MISMATCH"}


def test_any_logged_in_user_can_aggregate_submitted_results(data, make_user):
    """A-52: 제출된 결과는 로그인 사용자 모두가 열람한다."""
    outsider = make_user("outsider")
    assert agg(data, user=outsider)["points"]


def test_metric_list_and_experiment_filter(data):
    from apps.analytics.services import list_metrics

    assert list_metrics(actor_for(data.world.writer), str(data.world.project)) == ["점도"]
    r = agg(data, experiment_codes=["P-1-T261001"])
    assert [p["experiment_code"] for p in r["points"]] == ["P-1-T261001"]
