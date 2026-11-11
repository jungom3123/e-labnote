"""T31 — FR-030, FR-032 / AT-114: 결과 표 공개 범위(A-69·A-72). 초안은 만든 사람만, 제출 뒤 읽기 전원·쓰기 만든 사람."""
import pytest

from tests.conftest import TEST_PASSWORD, Api, actor_for, meta
from tests.integration.test_experiment_results import cells, cols, fx, res, view  # noqa: F401
from tests.integration.test_experiments import ex
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def login(name, mode=None):
    a = Api()
    body = {"login_name": name, "password": TEST_PASSWORD, **({"mode": mode} if mode else {})}
    assert a.post("/api/v1/auth/login", body).status_code == 200
    a.csrf = a.client.cookies["csrftoken"].value
    return a


def test_draft_result_table_is_hidden_from_others(fx, make_user):
    from apps.core.errors import NotFoundError

    cols(fx, 0)
    cells(fx, 1, (0, fx.visc, "5"))
    for who in (make_user("author2"), make_user("appr", approver=True), fx.world.admin):
        a = actor_for(who)
        for call in (lambda: ex().get_experiment(a, fx.eid),
                     lambda: res().put_columns(a, fx.eid, {"template_version_id": None, "extra_item_ids": []}, 2, meta()),
                     lambda: res().save_cells(a, fx.eid, {"cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": "1"}]}, 2, meta())):
            with pytest.raises(NotFoundError):
                call()


def test_submitted_table_is_readable_by_all_writable_by_owner_only(fx, make_user):
    from apps.core.errors import PermissionDeniedError

    cols(fx, 0)
    cells(fx, 1, (0, fx.visc, "5"))
    ex().submit_experiment(fx.w, fx.eid, 2, meta())
    for who in (make_user("author2"), make_user("appr", approver=True)):
        a = actor_for(who)
        assert ex().get_experiment(a, fx.eid)["result_table"]["cells"][fx.runs[0]][fx.visc]["value"] == "5"
        for call in (lambda: res().put_columns(a, fx.eid, {"template_version_id": None, "extra_item_ids": []}, 3, meta()),
                     lambda: res().save_cells(a, fx.eid, {"cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": "1"}]}, 3, meta())):
            with pytest.raises(PermissionDeniedError):
                call()
    assert cells(fx, 3, (0, fx.visc, "6"))["row_version"] == 4  # 만든 사람은 제출 뒤에도 고친다 (A-72)


def test_draft_results_stay_out_of_analytics_until_submitted(fx, make_user):
    from apps.analytics.services import aggregate_measurements

    cols(fx, 0)
    cells(fx, 1, (0, fx.visc, "5"))
    q = {"project_id": str(fx.world.project), "metric_name": "점도"}
    other = actor_for(make_user("author3"))
    assert len(aggregate_measurements(fx.w, q)["points"]) == 1 and aggregate_measurements(other, q)["points"] == []
    ex().submit_experiment(fx.w, fx.eid, 2, meta())
    assert len(aggregate_measurements(other, q)["points"]) == 1


def test_http_codes_and_project_state(fx, make_user):
    from apps.projects.models import Project

    url = f"/api/v1/experiments/{fx.eid}"
    body = {"expected_row_version": 0, "template_version_id": None, "extra_item_ids": []}
    anon = Api()
    assert anon.put(f"{url}/result-columns", body, key="a1").status_code == 403
    w = login("writer")
    r = w.put(f"{url}/result-columns", {**body, "template_version_id": fx.v1}, key="a2")
    assert r.status_code == 200 and len(r.json()["data"]["result_table"]["columns"]) == 2
    r = w.post(f"{url}/results", {"expected_row_version": 1, "cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": "<5"}]}, key="a3")
    assert r.status_code == 200 and r.json()["data"]["result_table"]["cells"][fx.runs[0]][fx.visc]["status"] == "BELOW_LIMIT"
    ro = login("writer", mode="REVIEW_ONLY")
    r = ro.post(f"{url}/results", {"expected_row_version": 2, "cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": "1"}]}, key="a4")
    assert r.status_code == 403 and r.json()["error"]["code"] == "MODE_RESTRICTED"
    stale = w.post(f"{url}/results", {"expected_row_version": 0, "cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": "1"}]}, key="a5")
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "STATE_CONFLICT"
    bad = w.post(f"{url}/results", {"expected_row_version": 2, "cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": "1" * 51}]}, key="a6")
    assert bad.status_code == 422 and bad.json()["error"]["fields"] == {"cells.0": "50자 이내로 입력하세요."}
    Project.objects.filter(id=fx.world.project).update(status="ARCHIVED")
    r = w.post(f"{url}/results", {"expected_row_version": 2, "cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": "1"}]}, key="a7")
    assert r.status_code == 409
