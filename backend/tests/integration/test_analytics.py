"""T19 — FR-024 / AT-068, AT-069: 측정 결과 집계."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_submission import grant, world  # noqa: F401

pytestmark = pytest.mark.django_db


@pytest.fixture
def data(world):
    from apps.catalog import services as c

    w = actor_for(world.writer)
    e1 = c.register_experiment(w, {"project_id": str(world.project), "code": "E-1", "title": "점도"}, meta())
    e2 = c.register_experiment(w, {"project_id": str(world.project), "code": "E-2", "title": "점도2"}, meta())
    s1 = c.register_sample(w, {"experiment_id": str(e1), "code": "S-1"}, meta())
    s2 = c.register_sample(w, {"experiment_id": str(e2), "code": "S-2"}, meta())

    def m(sample, value, status="MEASURED", unit="cP", method="B형", **extra):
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


def test_only_readable_projects_are_used(data, make_user):
    from apps.core.errors import PermissionDeniedError

    outsider = make_user("outsider")
    with pytest.raises(PermissionDeniedError):
        agg(data, user=outsider)


def test_metric_list_and_experiment_filter(data):
    from apps.analytics.services import list_metrics

    assert list_metrics(actor_for(data.world.writer), str(data.world.project)) == ["점도"]
    r = agg(data, experiment_codes=["E-1"])
    assert [p["experiment_code"] for p in r["points"]] == ["E-1"]
