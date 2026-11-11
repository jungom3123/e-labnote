"""T33 — FR-032, FR-024 / AT-125~AT-128, AT-130, AT-131: 비교 표 피벗·행 빼기·저장·CSV·요약·직접 입력 행."""
from decimal import Decimal

import pytest

from tests.conftest import TEST_PASSWORD, Api, actor_for, meta
from tests.integration.test_experiment_links import add_version
from tests.integration.test_experiments import audit, ex, view
from tests.integration.test_formulation_tables import issue, new_table
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def cmp():
    from apps.analytics import comparisons

    return comparisons


def res():
    from apps.catalog import results

    return results


def mk_item(world, name, unit="", kind="NUMBER", grades=None):
    from apps.measurements import services

    return str(services.create_item(actor_for(world.writer), {"name": name, "unit": unit, "kind": kind, **({"grade_options": grades} if grades else {})}, meta()))


@pytest.fixture
def fx(world):
    up, low = new_table(world, "상도", "상도", "U"), new_table(world, "하도", "하도", "L")
    f = {}
    for t, n, key in ((up, 3, "U"), (low, 2, "L")):
        for k in range(1, n + 1):
            r = issue(world, t["id"])
            fid = r.get("formulation_id") or r["id"]
            add_version(world, fid)
            f[f"{key}{k}"] = str(fid)
    items = dict(visc=mk_item(world, "점도", "cP"), visc2=mk_item(world, "점도", "mPa·s"), look=mk_item(world, "외관", "", "GRADE", ["우수", "양호"]),
                 gard=mk_item(world, "Gardner", "", "TEXT"))
    return type("F", (), {"world": world, "f": f, "up": up["id"], "low": low["id"], **items})


def exp(fx, day, codes=(), cells=(), user=None, submit=True, runs=None, slots=None):
    """실험 하나: 차시마다 codes의 배합(s1칸, 두 칸이면 slots 지정)을 넣고 cells=[(차시 번호 0..,item,value)]를 입력한다. 반환 (eid, run_ids)."""
    from apps.catalog import services as cat

    user = user or fx.world.writer
    a = actor_for(user)
    eid = ex().register_experiment(a, {"project_id": str(fx.world.project), "work_date": day}, meta())
    if slots:
        ex().put_slots(a, eid, {"slots": [{"id": "s1", "name": slots[0]}, {"name": slots[1]}]}, 0, meta())
    ver = lambda: view(user, eid)["row_version"]  # noqa: E731
    for c in codes:
        ex().link_formulations(a, eid, {"slot_id": "s1", "text": c}, ver(), meta())
    for _ in range((runs or 0) - len(view(user, eid)["runs"])):
        cat.record_execution(a, {"experiment_id": str(eid), "executed_date": day}, meta())
    rid = [r["id"] for r in view(user, eid)["runs"]]
    items = list(dict.fromkeys(i for _, i, _ in cells))
    if items:
        res().put_columns(a, eid, {"template_version_id": None, "extra_item_ids": items}, ver(), meta())
        res().save_cells(a, eid, {"cells": [{"run_id": rid[r], "item_id": i, "value": v} for r, i, v in cells]}, ver(), meta())
    if submit:
        ex().submit_experiment(a, eid, ver(), meta())
    return eid, rid


def D(formulations=(), items=(), excluded=(), manual=()):
    return {"formulation_ids": list(formulations), "item_ids": list(items), "excluded_run_ids": list(excluded), "manual_rows": list(manual)}


def P(fx, user=None, **kw):
    return cmp().pivot(actor_for(user or fx.world.writer), cmp().clean(D(**kw)))


# ---- AT-125 ----

def test_rows_per_run_order_columns_and_cells(fx):
    f = fx.f
    a, _ = exp(fx, "2026-04-02", ["P-1-U-001"], [(0, fx.visc, "1200")])
    b, brun = exp(fx, "2026-04-01", ["P-1-U-001", "P-1-U-001"], [(0, fx.visc, "<5"), (1, fx.visc, "10.7"), (0, fx.look, "우수"), (1, fx.gard, "Z6"), (1, fx.visc2, "N/D")])
    p = P(fx, formulations=[f["U1"]], items=[fx.visc, fx.look])
    assert [r["label"] for r in p["rows"]] == ["P-1-T260401#1", "P-1-T260401#2", "P-1-T260402#1"]
    assert p["rows"][0]["cells"] == {fx.visc: {"value": "<5", "status": "BELOW_LIMIT"}, fx.look: {"value": "우수", "status": "MEASURED"}}
    assert p["rows"][1]["cells"] == {fx.visc: {"value": "10.7", "status": "MEASURED"}}  # 요청 안 한 Gardner는 cells에 없다
    assert p["rows"][2]["cells"] == {fx.visc: {"value": "1200", "status": "MEASURED"}} and "work_date" in p["rows"][0]
    assert p["rows"][0]["formulations"] == [{"slot_name": "", "formulation_id": f["U1"], "code": "P-1-U-001", "version_no": 1}]
    assert p["formulations"][0]["row_count"] == 3 and p["rows"][0]["group_formulation_id"] == f["U1"] and p["truncated"] is False
    assert {c["item_id"] for c in p["available_items"]} == {fx.visc, fx.look, fx.gard, fx.visc2}  # 값이 있는 항목 전부
    assert [(c["name"], c["unit"]) for c in p["columns"]] == [("점도", "cP"), ("외관", "")]
    # 이름은 같고 단위가 다른 항목은 다른 열
    p = P(fx, formulations=[f["U1"]], items=[fx.visc, fx.visc2])
    assert [c["unit"] for c in p["columns"]] == ["cP", "mPa·s"] and p["rows"][1]["cells"][fx.visc2] == {"value": "N/D", "status": "NOT_MEASURED"}
    assert fx.visc2 not in p["rows"][0]["cells"]  # 값 없는 칸은 키 없음
    # 마스터 이름을 고치면 머리글이 바뀐다, 사용 중지 항목도 열로
    from apps.measurements import services

    services.update_item(actor_for(fx.world.writer), fx.look, {"name": "겉모양", "active": False}, meta())
    col = P(fx, formulations=[f["U1"]], items=[fx.look])["columns"][0]
    assert (col["name"], col["active"]) == ("겉모양", False)


def test_templated_and_extra_items_share_a_column_and_two_slots_and_two_formulations(fx):
    from apps.measurements import services

    f, w = fx.f, actor_for(fx.world.writer)
    tpl = services.create_template(w, {"name": "t"}, meta())
    v1 = services.create_template_version(w, tpl, {"item_ids": [fx.visc]}, meta()).id
    eid, rid = exp(fx, "2026-04-01", ["P-1-U-001"], slots=("상도", "하도"), submit=False)
    res().put_columns(w, eid, {"template_version_id": str(v1), "extra_item_ids": []}, view(fx.world.writer, eid)["row_version"], meta())
    res().save_cells(w, eid, {"cells": [{"run_id": rid[0], "item_id": fx.visc, "value": "5"}]}, view(fx.world.writer, eid)["row_version"], meta())
    ex().link_formulations(w, eid, {"slot_id": view(fx.world.writer, eid)["slots"][1]["id"], "text": "P-1-L-001", "table_id": fx.low}, view(fx.world.writer, eid)["row_version"], meta())
    ex().submit_experiment(w, eid, view(fx.world.writer, eid)["row_version"], meta())
    exp(fx, "2026-04-03", ["P-1-U-001"], [(0, fx.visc, "7")])  # 추가 항목으로 같은 열
    p = P(fx, formulations=[f["L1"], f["U1"]], items=[fx.visc])
    assert [r["cells"][fx.visc]["value"] for r in p["rows"]] == ["5", "7"]
    two = p["rows"][0]["formulations"]
    assert [(s["slot_name"], s["code"]) for s in two] == [("상도", "P-1-U-001"), ("하도", "P-1-L-001")]
    assert p["rows"][0]["group_formulation_id"] == f["L1"] and p["rows"][1]["group_formulation_id"] == f["U1"]  # 두 배합에 걸린 차시는 한 번, 앞선 묶음
    assert [x["row_count"] for x in p["formulations"]] == [1, 1]
    # 칸이 빈 차시: null 값들
    e3, _ = exp(fx, "2026-04-04", ["P-1-U-002"], slots=("상도", "하도"))
    row = P(fx, formulations=[f["U2"]])["rows"][0]
    assert row["formulations"][1] == {"slot_name": "하도", "formulation_id": None, "code": None, "version_no": None}


def test_old_samples_are_ignored_empty_formulation_and_run_edits(fx):
    from apps.catalog import services as cat

    f, w = fx.f, actor_for(fx.world.writer)
    eid, rid = exp(fx, "2026-04-01", ["P-1-U-001"], [(0, fx.visc, "1")])
    s = cat.register_sample(w, {"experiment_id": str(eid), "execution_id": rid[0], "code": "OLD"}, meta())
    from apps.catalog.models import MeasurementResult, Sample

    MeasurementResult.objects.create(sample=Sample.objects.get(id=s), item_id=fx.visc2, metric_name="점도", unit="mPa·s", value_text="9", value_decimal=Decimal(9), value_status="MEASURED")
    p = P(fx, formulations=[f["U1"], f["U3"]], items=[fx.visc, fx.visc2])
    assert p["rows"][0]["cells"].keys() == {fx.visc} and [x["row_count"] for x in p["formulations"]] == [1, 0]
    assert fx.visc2 not in {c["item_id"] for c in p["available_items"]}
    # A-80: 차시 배합 교체 -> 새 배합 묶음, 값 유지
    ex().link_formulations(w, eid, {"slot_id": "s1", "run_id": rid[0], "text": "P-1-U-003"}, view(fx.world.writer, eid)["row_version"], meta())
    p = P(fx, formulations=[f["U1"], f["U3"]], items=[fx.visc])
    assert [x["row_count"] for x in p["formulations"]] == [0, 1] and p["rows"][0]["cells"][fx.visc]["value"] == "1"
    # 약어 없는 옛 번호
    from apps.catalog.models import Experiment

    Experiment.objects.filter(id=eid).update(code="T260401")
    assert P(fx, formulations=[f["U3"]])["rows"][0]["label"] == "P-1 · T260401#1"
    # 차시를 지우면 행이 사라진다
    e2, r2 = exp(fx, "2026-04-09", ["P-1-U-002"], [(0, fx.visc, "3")], submit=False)
    assert len(P(fx, formulations=[f["U2"]])["rows"]) == 1
    ex().delete_run(w, e2, r2[0], view(fx.world.writer, e2)["row_version"], meta())
    assert P(fx, formulations=[f["U2"]])["rows"] == []


def test_excluded_runs_and_limits_and_validation(fx):
    from apps.core.errors import ValidationFailedError

    f = fx.f
    eid, rid = exp(fx, "2026-04-01", ["P-1-U-001", "P-1-U-001"], [(0, fx.visc, "1"), (1, fx.visc2, "2")])
    p = P(fx, formulations=[f["U1"]], items=[fx.visc], excluded=[rid[1], "00000000-0000-4000-8000-000000000001"])
    assert [r["run_id"] for r in p["rows"]] == [rid[0]] and p["excluded"] == [{"run_id": rid[1], "label": "P-1-T260401#2"}]
    assert fx.visc2 not in {c["item_id"] for c in p["available_items"]}  # 뺀 행의 값은 available_items에서도 빠짐
    p = P(fx, formulations=[f["U1"]], excluded=rid)
    assert p["rows"] == [] and p["formulations"][0]["row_count"] == 0 and p["summary"] == {}
    assert P(fx)["rows"] == [] and P(fx)["formulations"] == []
    cases = [
        (D(formulations=[f["U1"]] * 2), "formulation_ids", "같은 배합이 두 번 들어 있습니다."),
        (D(formulations=["00000000-0000-4000-8000-000000000002"]), "formulation_ids", "존재하지 않는 배합이 있습니다."),
        (D(items=["00000000-0000-4000-8000-000000000002"]), "item_ids", "존재하지 않는 항목이 있습니다."),
        (D(items=[fx.visc] * 2), "item_ids", "같은 항목이 두 번 들어 있습니다."),
        ({**D(), "formulation_ids": "x"}, "formulation_ids", "목록이어야 합니다."),
        ({**D(), "item_ids": ["not-uuid"]}, "item_ids", "ID가 올바르지 않습니다."),
        ({k: v for k, v in D().items() if k != "manual_rows"}, "manual_rows", "필수입니다."),
    ]
    import uuid

    cases += [(D(formulations=[str(uuid.uuid4()) for _ in range(51)]), "formulation_ids", "배합은 50개까지입니다."),
              (D(items=[str(uuid.uuid4()) for _ in range(41)]), "item_ids", "항목은 40개까지입니다."),
              (D(excluded=[str(uuid.uuid4()) for _ in range(501)]), "excluded_run_ids", "뺀 행은 500개까지입니다.")]
    for d, key, msg in cases:
        with pytest.raises(ValidationFailedError) as e:
            cmp().clean(d)
        assert e.value.fields == {key: msg}


def test_rows_are_truncated_at_500(fx, monkeypatch):
    monkeypatch.setattr(cmp(), "MAX_ROWS", 2)
    exp(fx, "2026-04-01", ["P-1-U-001"] * 3)
    p = P(fx, formulations=[fx.f["U1"]])
    assert len(p["rows"]) == 2 and p["truncated"] is True


# ---- AT-130 요약 ----

def test_summary_pure_function():
    s = cmp()._summary
    D_ = Decimal
    assert s([D_(1200), D_(1350)]) == {"count": 2, "min": "1200", "max": "1350", "mean": "1275"}
    assert s([D_(1), D_(2), D_(2)])["mean"] == "1.66667"
    assert s([D_("10.70")]) == {"count": 1, "min": "10.7", "max": "10.7", "mean": "10.7"}
    assert s([D_(-3), D_(-1)]) == {"count": 2, "min": "-3", "max": "-1", "mean": "-2"}
    assert s([]) is None


def test_summary_counts_only_measured_numbers(fx):
    f = fx.f
    exp(fx, "2026-04-01", ["P-1-U-001"], [(0, fx.visc, "１０"), (0, fx.look, "우수")])
    exp(fx, "2026-04-02", ["P-1-U-001"], [(0, fx.visc, "10")])  # 값이 같아도 다른 차시는 따로 센다
    exp(fx, "2026-04-03", ["P-1-U-001"], [(0, fx.visc, "<5")])
    exp(fx, "2026-04-04", ["P-1-U-001"], [(0, fx.visc, "N/D")])
    exp(fx, "2026-04-05", ["P-1-U-001"], [(0, fx.visc, ">100")])
    exp(fx, "2026-04-06", ["P-1-U-001"], [(0, fx.visc2, "-")])
    p = P(fx, formulations=[f["U1"]], items=[fx.visc, fx.visc2, fx.look, fx.gard])
    assert p["summary"] == {fx.visc: {"count": 2, "min": "10", "max": "10", "mean": "10"}}  # 등급·글자·값 없는 숫자 열은 키 없음
    # 직접 입력 행의 숫자는 들어가고 글자는 안 들어간다
    p = P(fx, formulations=[f["U1"]], items=[fx.visc], manual=[{"label": "경쟁사", "cells": {fx.visc: "20"}}, {"label": "x", "cells": {fx.visc: "N/D"}}])
    assert p["summary"][fx.visc] == {"count": 3, "min": "10", "max": "20", "mean": "13.3333"}
    # 뺀 행은 요약에서 빠진다
    first = P(fx, formulations=[f["U1"]], items=[fx.visc])["rows"][0]["run_id"]
    assert P(fx, formulations=[f["U1"]], items=[fx.visc], excluded=[first])["summary"][fx.visc]["count"] == 1


# ---- AT-131 직접 입력 행 ----

def test_manual_rows_interpretation_and_validation(fx):
    from apps.core.errors import ValidationFailedError

    f = fx.f
    row = {"label": " 경쟁사 A ", "cells": {fx.visc: "１０", fx.look: "아무거나", fx.gard: "  ", fx.visc2: "<5"}}
    p = P(fx, formulations=[f["U1"]], items=[fx.visc, fx.look, fx.gard, fx.visc2], manual=[row, {"label": "B", "cells": {fx.visc: ">100"}}, {"label": "C", "cells": {fx.visc: "N/D"}}])
    m = p["manual_rows"]
    assert [r["label"] for r in m] == ["경쟁사 A", "B", "C"] and p["rows"] == []
    assert m[0]["cells"] == {fx.visc: {"value": "１０", "status": "MEASURED"}, fx.look: {"value": "아무거나", "status": "MEASURED"}, fx.visc2: {"value": "<5", "status": "BELOW_LIMIT"}}
    assert m[1]["cells"][fx.visc]["status"] == "ABOVE_LIMIT" and m[2]["cells"][fx.visc]["status"] == "NOT_MEASURED"
    long = "x" * 51
    bad = [({"label": ""}, "manual_rows.0.label"), ({"label": "   "}, "manual_rows.0.label"), ({"label": long}, "manual_rows.0.label"),
           ({"label": "a", "cells": {fx.visc: long}}, "manual_rows.0.cells"), ({"label": "a", "cells": {fx.gard: "1"}}, "manual_rows.0.cells"),
           ({"label": "a", "cells": {fx.visc: "1e20"}}, "manual_rows.0.cells"), ({"label": "a", "cells": []}, "manual_rows.0.cells")]
    for r, key in bad:
        with pytest.raises(ValidationFailedError) as e:
            cmp().clean(D(items=[fx.visc], manual=[r]))
        assert list(e.value.fields) == [key]
    with pytest.raises(ValidationFailedError) as e:
        cmp().clean(D(items=[fx.visc], manual=[{"label": "a", "cells": {fx.visc: "1e20"}}]))
    assert e.value.fields[key] == "숫자가 너무 큽니다."
    with pytest.raises(ValidationFailedError) as e:
        cmp().clean(D(manual=[{"label": "a"}] * 21))
    assert e.value.fields == {"manual_rows": "직접 입력 행은 20개까지입니다."}
    # 항목 종류가 다른 열에 같은 원문 -> 해석은 열 종류를 따른다
    p = P(fx, items=[fx.visc, fx.gard], manual=[{"label": "a", "cells": {fx.visc: "<5", fx.gard: "<5"}}])
    assert [p["manual_rows"][0]["cells"][i]["status"] for i in (fx.visc, fx.gard)] == ["BELOW_LIMIT", "MEASURED"]
    from apps.catalog.models import MeasurementResult, Sample

    assert not MeasurementResult.objects.exists() and not Sample.objects.exists()


# ---- AT-127 저장한 표 ----

def logged_in(name):
    a = Api()
    assert a.post("/api/v1/auth/login", {"login_name": name, "password": TEST_PASSWORD}).status_code == 200
    a.csrf = a.client.cookies["csrftoken"].value
    return a


def test_saved_comparison_crud_live_view_and_audit(fx):
    from apps.audit.models import AuditEvent

    f = fx.f
    eid, rid = exp(fx, "2026-04-01", ["P-1-U-001"], [(0, fx.visc, "1")])
    a = logged_in("writer")
    body = {"name": "하도 변경", **D([f["U1"]], [fx.visc], [rid[0], "00000000-0000-4000-8000-000000000009"], [{"label": "B", "cells": {fx.visc: "9"}}, {"label": "A", "cells": {}}])}
    r = a.post("/api/v1/comparisons", body, key="k1")
    assert r.status_code == 201
    c = r.json()["data"]
    assert c["row_version"] == 0 and c["owner"]["display_name"] == "합성 사용자" and [m["label"] for m in c["manual_rows"]] == ["B", "A"]
    assert c["manual_rows"][0]["cells"] == {fx.visc: "9"}  # 원문만 저장
    assert a.post("/api/v1/comparisons", body, key="k1").json()["data"]["id"] == c["id"]  # 같은 요청키 재생
    assert a.post("/api/v1/comparisons", {**body, "name": "다른"}, key="k1").status_code == 409
    assert a.post("/api/v1/comparisons", {**body, "name": ""}, key="k2").status_code == 422
    assert a.post("/api/v1/comparisons", {**body, "name": "x" * 101}, key="k3").json()["error"]["fields"] == {"name": "이름을 1~100자로 입력하세요."}
    assert a.post("/api/v1/comparisons", {"name": "빈 표", **D()}, key="k4").status_code == 201
    lst = a.get("/api/v1/comparisons").json()["data"]
    assert len(lst) == 2 and {"formulation_count": 1, "item_count": 1, "manual_row_count": 2}.items() <= next(x for x in lst if x["id"] == c["id"]).items()
    # 뺀 행은 다시 열어도 빠져 있고, 저장 뒤 새 값·새 행이 보인다(A-92)
    got = a.get(f"/api/v1/comparisons/{c['id']}").json()["data"]
    assert cmp().pivot(actor_for(fx.world.writer), cmp().clean({k: got[k] for k in D()}))["rows"] == []
    exp(fx, "2026-04-02", ["P-1-U-001"], [(0, fx.visc, "5")])
    assert [r_["cells"][fx.visc]["value"] for r_ in cmp().pivot(actor_for(fx.world.writer), cmp().clean({k: got[k] for k in D()}))["rows"]] == ["5"]
    # 고치기
    put = lambda b, key: a.put(f"/api/v1/comparisons/{c['id']}", b, key=key)  # noqa: E731
    assert put({"expected_row_version": 5, **body}, "u0").status_code == 409
    same = put({"expected_row_version": 0, **body}, "u1").json()["data"]
    assert same["row_version"] == 0 and not AuditEvent.objects.filter(action="comparison.updated").exists()  # 내용이 같으면 그대로
    chg = put({"expected_row_version": 0, **{**body, "manual_rows": [{"label": "B", "cells": {fx.visc: "8"}}]}}, "u2").json()["data"]
    assert chg["row_version"] == 1 and chg["manual_rows"][0]["cells"] == {fx.visc: "8"}
    ev = list(AuditEvent.objects.filter(action="comparison.updated"))
    assert len(ev) == 1 and ev[0].before_ref == "하도 변경 · 배합 1 · 항목 1 · 뺀 행 2 · 직접 입력 2" and ev[0].after_ref.endswith("직접 입력 1")
    assert "8" not in ev[0].after_ref.split("·")[-1] and "9" not in ev[0].before_ref.split("·")[-1]  # 값 글자는 감사기록에 없다
    assert AuditEvent.objects.filter(action="comparison.created", after_ref="하도 변경 · 배합 1 · 항목 1 · 뺀 행 2 · 직접 입력 2").exists()
    assert put({"expected_row_version": 0, **body}, "u3").status_code == 409  # 낡은 버전
    # 삭제
    assert a.delete(f"/api/v1/comparisons/{c['id']}", key="d1").status_code == 204
    assert a.delete(f"/api/v1/comparisons/{c['id']}", key="d2").status_code == 404
    assert a.get(f"/api/v1/comparisons/{c['id']}").status_code == 404 and len(a.get("/api/v1/comparisons").json()["data"]) == 1
    assert AuditEvent.objects.filter(action="comparison.deleted").count() == 1


def test_deactivated_owner_table_stays_and_another_author_can_copy(fx, make_user):
    make_user("author2")
    f = fx.f
    a = logged_in("writer")
    c = a.post("/api/v1/comparisons", {"name": "원본", **D([f["U1"]])}, key="k").json()["data"]
    fx.world.writer.is_active = False
    fx.world.writer.save()
    b = logged_in("author2")
    assert b.get(f"/api/v1/comparisons/{c['id']}").status_code == 200 and len(b.get("/api/v1/comparisons").json()["data"]) == 1
    assert b.post("/api/v1/comparisons", {"name": "내 것", **D([f["U1"]])}, key="k").status_code == 201


def test_saved_comparison_is_in_backup_models():
    from django.apps import apps

    assert apps.get_model("analytics", "SavedComparison") in apps.get_models()
    from apps.operations import backup

    assert "analytics" not in backup.EXCLUDED_APPS


# ---- AT-128 CSV ----

def test_safe_formula_guard():
    s = cmp()._safe
    assert [s(x) for x in ("=1+1", "+1", "@x", "\tx", "-")] == ["'=1+1", "'+1", "'@x", "'\tx", "'-"]
    assert s("-0.5", True) == "-0.5" and s("<5") == "<5" and s("우수") == "우수" and s("") == ""


def test_csv_layout_summary_and_audit(fx):
    import csv
    import io

    from apps.audit.models import AuditEvent

    f = fx.f
    exp(fx, "2026-04-01", ["P-1-U-001"], [(0, fx.visc, "-0.5"), (0, fx.look, "=HYPERLINK(1)")])
    exp(fx, "2026-04-02", ["P-1-U-001"], [(0, fx.visc, '1,2"x\ny')], user=fx.world.writer, submit=False)
    a = logged_in("writer")
    body = D([f["U1"]], [fx.visc, fx.look], [], [{"label": "=SUM(A1)", "cells": {fx.visc: "3"}}])
    r = a.post("/api/v1/comparisons/pivot.csv", body)
    assert r.status_code == 200 and r["Content-Type"].startswith("text/csv") and "attachment" in r["Content-Disposition"] and r["Cache-Control"] == "private, no-store"
    raw = r.content
    assert raw.startswith(b"\xef\xbb\xbf")
    rows = list(csv.reader(io.StringIO(raw.decode("utf-8-sig"))))
    assert rows[0] == ["배합", "행", "실험일", "점도 (cP)", "외관 (단위 없음)"]
    assert rows[1] == ["P-1-U-001 v1", "P-1-T260401#1", "2026-04-01", "-0.5", "'=HYPERLINK(1)"]
    assert rows[2][1] == "P-1-T260402#1 (초안)" and rows[2][3] == '1,2"x\ny'  # 인용된 값이 한 칸으로 돌아온다
    assert rows[3] == ["직접 입력", "'=SUM(A1)", "", "3", ""]
    piv = a.post("/api/v1/comparisons/pivot", body).json()["data"]["summary"][fx.visc]
    assert rows[4:] == [["", "개수", "", piv["count"].__str__(), ""], ["", "최소", "", piv["min"], ""], ["", "최대", "", piv["max"], ""], ["", "평균", "", piv["mean"], ""]]
    assert (piv["count"], piv["min"]) == (2, "-0.5")
    ev = AuditEvent.objects.get(action="comparison.exported")
    assert ev.after_ref == "배합 1 · 항목 2 · 행 3 · 직접 입력 1"
    off = list(csv.reader(io.StringIO(a.post("/api/v1/comparisons/pivot.csv?summary=0", body).content.decode("utf-8-sig"))))
    assert off == rows[:4]  # 요약 끄기: 요약 네 줄만 빠진다
    # 내 초안은 내 CSV에 있다(남의 초안은 보안 시험)
    exp(fx, "2026-04-03", ["P-1-U-001"], [(0, fx.visc, "77")], user=fx.world.writer, submit=False)
    assert b"77" in a.post("/api/v1/comparisons/pivot.csv", body).content


# ---- 보강: 멱등·404·경계 ----

def test_put_idempotency_missing_version_and_unknown_ids(fx, make_user):
    make_user("author2")
    body = {"name": "표", **D([fx.f["U1"]])}
    a = logged_in("writer")
    c = a.post("/api/v1/comparisons", body, key="k").json()["data"]
    url = f"/api/v1/comparisons/{c['id']}"
    chg = {"expected_row_version": 0, **body, "name": "바꿈"}
    first = a.put(url, chg, key="same")
    again = a.put(url, chg, key="same")  # 같은 키·같은 본문은 재생
    assert first.status_code == again.status_code == 200 and first.json()["data"]["row_version"] == again.json()["data"]["row_version"] == 1
    r = a.put(url, {**chg, "name": "또 바꿈"}, key="same")
    assert r.status_code == 409 and r.json()["error"]["code"] == "IDEMPOTENCY_MISMATCH"
    assert a.put(url, body, key="nov").status_code == 400  # expected_row_version 없음
    assert logged_in("author2").put(url, body, key="nov2").status_code == 403  # 남은 400이 아니라 403
    ghost = "/api/v1/comparisons/00000000-0000-4000-8000-0000000000aa"
    assert a.put(ghost, chg, key="g1").status_code == 404 and a.delete(ghost, key="g2").status_code == 404


def test_excluded_only_lists_runs_still_in_requested_formulations(fx):
    exp_id, rid = exp(fx, "2026-04-01", ["P-1-U-001"], [])
    assert P(fx, formulations=[fx.f["U1"]], excluded=rid)["excluded"] != []
    assert P(fx, formulations=[fx.f["U2"]], excluded=rid)["excluded"] == []


def test_row_count_is_counted_before_truncation(fx, monkeypatch):
    monkeypatch.setattr(cmp(), "MAX_ROWS", 2)
    exp(fx, "2026-04-01", ["P-1-U-001"] * 3)
    exp(fx, "2026-04-02", ["P-1-U-002"])
    p = P(fx, formulations=[fx.f["U1"], fx.f["U2"]])
    assert p["truncated"] is True and len(p["rows"]) == 2 and [x["row_count"] for x in p["formulations"]] == [3, 1]


def test_csv_guards_headers_and_control_char_cells():
    import csv
    import io

    col = {"item_id": "i", "name": "=cmd", "unit": "", "kind": "TEXT", "grade_options": [], "active": True}
    cell = lambda v: {"i": {"value": v, "status": "MEASURED"}}  # noqa: E731
    p = {"columns": [col], "rows": [{"formulations": [], "label": "L", "experiment_status": "SUBMITTED", "work_date": None, "cells": cell("\tx")}],
         "manual_rows": [{"label": "m", "cells": cell("\rx")}], "summary": {}}
    rows = list(csv.reader(io.StringIO(cmp().to_csv(p).decode("utf-8-sig"), newline="")))
    assert rows[0][3] == "'=cmd (단위 없음)" and rows[1][3] == "'\tx" and rows[2][3] == "'\rx"


def test_manual_cell_must_be_text_and_key_is_normalized(fx):
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError) as e:
        cmp().clean(D(items=[fx.visc], manual=[{"label": "a", "cells": {fx.visc: 5}}]))
    assert e.value.fields == {"manual_rows.0.cells": "글자로 입력하세요."}
    out = cmp().clean(D(items=[fx.visc], manual=[{"label": "a", "cells": {fx.visc.upper(): "1"}}]))
    assert out["manual_rows"][0]["cells"] == {fx.visc: "1"}
    with pytest.raises(ValidationFailedError):
        cmp().clean(D(items=[fx.visc], manual=[{"label": "a", "cells": {"zz": "1"}}]))
