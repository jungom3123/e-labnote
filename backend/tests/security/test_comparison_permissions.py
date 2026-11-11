"""T33 — FR-032 / AT-126: 비교 표 공개 범위(A-55·A-69·A-72·A-75·A-91). 남의 초안은 어디에도 새지 않는다."""
import pytest

from tests.conftest import TEST_PASSWORD, Api, actor_for, meta
from tests.integration.test_comparisons import D, exp, fx  # noqa: F401
from tests.integration.test_experiments import ex, view
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def login(name, mode=None):
    a = Api()
    assert a.post("/api/v1/auth/login", {"login_name": name, "password": TEST_PASSWORD, **({"mode": mode} if mode else {})}).status_code == 200
    a.csrf = a.client.cookies["csrftoken"].value
    return a


def pivot(a, d):
    r = a.post("/api/v1/comparisons/pivot", d)
    assert r.status_code == 200, r.content
    return r.json()["data"]


def test_other_users_drafts_never_leak_anywhere(fx, make_user):
    f = fx.f
    make_user("author2")
    make_user("appr", approver=True)
    eid, rid = exp(fx, "2026-04-01", ["P-1-U-001"], [(0, fx.visc, "5"), (0, fx.look, "우수")], submit=False)
    d = D([f["U1"]], [fx.visc], [rid[0]], [])
    mine = pivot(login("writer"), D([f["U1"]], [fx.visc]))
    assert mine["rows"][0]["experiment_status"] == "DRAFT" and mine["summary"][fx.visc]["count"] == 1
    for name in ("author2", "appr"):
        a = login(name)
        for body in (D([f["U1"]], [fx.visc]), d):
            p = pivot(a, body)
            assert p["rows"] == [] and p["excluded"] == [] and p["summary"] == {} and p["available_items"] == []
            assert p["formulations"][0]["row_count"] == 0
        csv = a.post("/api/v1/comparisons/pivot.csv", D([f["U1"]], [fx.visc])).content.decode("utf-8-sig")
        assert "P-1-T2604" not in csv and len(csv.splitlines()) == 5  # 머리 + 요약 네 줄
    # 제출 뒤에는 다른 Author·Approver에게도 나온다
    ex().submit_experiment(actor_for(fx.world.writer), eid, view(fx.world.writer, eid)["row_version"], meta())
    for name in ("author2", "appr"):
        p = pivot(login(name), D([f["U1"]], [fx.visc]))
        assert [r["experiment_status"] for r in p["rows"]] == ["SUBMITTED"] and p["summary"][fx.visc]["count"] == 1


def test_voided_experiment_is_hidden_even_from_its_creator(fx):
    from apps.catalog.models import Experiment

    eid, _ = exp(fx, "2026-04-01", ["P-1-U-001"], [(0, fx.visc, "5")], submit=False)
    Experiment.objects.filter(id=eid).update(status="VOID")
    assert pivot(login("writer"), D([fx.f["U1"]], [fx.visc]))["rows"] == []


def test_saved_comparison_shows_viewers_own_scope_and_everyones_manual_rows(fx, make_user):
    f = fx.f
    make_user("author2")
    exp(fx, "2026-04-01", ["P-1-U-001"], [(0, fx.visc, "5")], submit=False)
    w = login("writer")
    c = w.post("/api/v1/comparisons", {"name": "내 표", **D([f["U1"]], [fx.visc], [], [{"label": "경쟁사", "cells": {fx.visc: "9"}}])}, key="k").json()["data"]
    o = login("author2")
    got = o.get(f"/api/v1/comparisons/{c['id']}").json()["data"]
    assert o.get("/api/v1/comparisons").status_code == 200 and got["manual_rows"][0]["label"] == "경쟁사"
    p = pivot(o, {k: got[k] for k in D()})
    assert p["rows"] == [] and p["manual_rows"][0]["cells"][fx.visc]["value"] == "9"  # 저장한 사람의 초안 행은 안 보이고 직접 입력 행은 보인다


def test_write_rules_approver_other_author_and_owner(fx, make_user):
    f = fx.f
    make_user("author2")
    make_user("appr", approver=True)
    w, o, ap = login("writer"), login("author2"), login("appr")
    body = {"name": "표", **D([f["U1"]])}
    c = w.post("/api/v1/comparisons", body, key="k").json()["data"]
    assert ap.post("/api/v1/comparisons", body, key="k2").status_code == 403  # Approver는 저장하지 못한다
    assert pivot(ap, D([f["U1"]])) and ap.post("/api/v1/comparisons/pivot.csv", D([f["U1"]])).status_code == 200
    assert ap.get(f"/api/v1/comparisons/{c['id']}").status_code == 200 and ap.get("/api/v1/comparisons").status_code == 200
    url = f"/api/v1/comparisons/{c['id']}"
    for a in (o, ap):
        r = a.put(url, {"expected_row_version": 0, **body, "name": "바꿈"}, key="u")
        assert r.status_code == 403 and r.json()["error"]["code"] == "PERMISSION_DENIED"
        assert a.delete(url, key="d").status_code == 403
    assert w.put(url, {"expected_row_version": 0, **body, "name": "바꿈"}, key="u").status_code == 200
    assert w.delete(url, key="d").status_code == 204


def test_review_only_session_and_anonymous(fx):
    f = fx.f
    body = {"name": "표", **D([f["U1"]])}
    w = login("writer")
    c = w.post("/api/v1/comparisons", body, key="k").json()["data"]
    url = f"/api/v1/comparisons/{c['id']}"
    r = login("writer", mode="REVIEW_ONLY")
    calls = [lambda: r.post("/api/v1/comparisons/pivot", D()), lambda: r.post("/api/v1/comparisons/pivot.csv", D()),
             lambda: r.post("/api/v1/comparisons", body, key="k2"), lambda: r.put(url, {"expected_row_version": 0, **body}, key="u"),
             lambda: r.delete(url, key="d")]
    for call in calls:
        res = call()
        assert res.status_code == 403 and res.json()["error"]["code"] == "MODE_RESTRICTED"
    assert r.get("/api/v1/comparisons").status_code == 200
    anon = Api()
    for res in (anon.post("/api/v1/comparisons/pivot", D()), anon.post("/api/v1/comparisons/pivot.csv", D()), anon.post("/api/v1/comparisons", body, key="k"),
                anon.get("/api/v1/comparisons"), anon.get(url), anon.put(url, {"expected_row_version": 0, **body}, key="u"), anon.delete(url, key="d")):
        assert res.status_code == 403
    # 옛 집계 끝점은 없어졌다
    for path in ("/api/v1/analytics/measurements", "/api/v1/analytics/metrics"):
        assert w.get(path).status_code == 404
