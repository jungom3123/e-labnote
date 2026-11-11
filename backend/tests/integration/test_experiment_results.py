"""T31 — FR-030, FR-028, FR-024 / AT-111~AT-113: 항목 종류 TEXT·값 제약·결과 열·셀 저장·해석·분석 호환."""
import importlib

import pytest
from django.db import IntegrityError, transaction

from tests.conftest import actor_for, meta
from tests.integration.test_experiments import audit, ex, make, view
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def ms():
    from apps.measurements import services

    return services


def res():
    from apps.catalog import results

    return results


@pytest.fixture
def fx(world):
    """실험(차시 2개) + 항목 점도(NUMBER)·외관(GRADE)·Gardner(TEXT) + 템플릿 v1(점도·외관)."""
    from apps.catalog import services as cat
    from apps.catalog.models import Experiment

    w = actor_for(world.writer)
    visc = ms().create_item(w, {"name": "점도", "unit": "cP", "kind": "NUMBER"}, meta())
    look = ms().create_item(w, {"name": "외관", "unit": "", "kind": "GRADE", "grade_options": ["우수", "양호", "불량"]}, meta())
    gard = ms().create_item(w, {"name": "Gardner", "unit": "", "kind": "TEXT"}, meta())
    tpl = ms().create_template(w, {"name": "코팅 기본"}, meta())
    v1 = ms().create_template_version(w, tpl, {"item_ids": [str(visc), str(look)]}, meta()).id
    eid = make(world.writer, world, work_date="2026-04-01")
    for _ in range(2):
        cat.record_execution(w, {"experiment_id": str(eid), "executed_date": "2026-04-01"}, meta())
    runs = [r["id"] for r in view(world.writer, eid)["runs"]]
    Experiment.objects.filter(id=eid).update(row_version=0)  # 옛 끝점으로 차시를 만들며 오른 버전을 되돌려 시험 버전 계산을 단순하게 한다
    return type("F", (), {"world": world, "w": w, "eid": eid, "visc": str(visc), "look": str(look), "gard": str(gard),
                          "tpl": tpl, "v1": str(v1), "runs": runs})


def cols(fx, version, template_version_id="keep", extra=()):
    tv = fx.v1 if template_version_id == "keep" else template_version_id
    return res().put_columns(fx.w, fx.eid, {"template_version_id": tv, "extra_item_ids": list(extra)}, version, meta())


def cells(fx, version, *items, key=None):
    """items: (run_index, item_id, value)"""
    data = {"cells": [{"run_id": fx.runs[r], "item_id": i, "value": v} for r, i, v in items]}
    return res().save_cells(fx.w, fx.eid, data, version, meta(key))


def table(fx):
    return view(fx.world.writer, fx.eid)["result_table"]


# ---- AT-111 항목 종류 TEXT·값 제약·item NOT NULL ----

def test_text_kind_is_created_and_validated(world):
    from apps.core.errors import ValidationFailedError

    w = actor_for(world.writer)
    i = ms().create_item(w, {"name": "Gardner", "unit": "", "kind": "TEXT"}, meta())
    assert i and ms().list_items(w)[0]["kind"] == "TEXT"
    with pytest.raises(ValidationFailedError) as e:
        ms().create_item(w, {"name": "g2", "unit": "", "kind": "TEXT", "grade_options": ["a", "b"]}, meta())
    assert e.value.fields == {"grade_options": "글자 항목에는 등급 선택지를 넣지 않습니다."}
    with pytest.raises(ValidationFailedError) as e:
        ms().create_item(w, {"name": "g3", "unit": "", "kind": "X"}, meta())
    assert e.value.fields == {"kind": "NUMBER, GRADE 또는 TEXT여야 합니다."}
    with pytest.raises(ValidationFailedError) as e:
        ms().update_item(w, i, {"kind": "NUMBER"}, meta())
    assert e.value.fields == {"kind": "종류는 바꿀 수 없습니다."}


def test_result_check_constraint_and_item_not_null(fx):
    from apps.catalog.models import MeasurementResult, Sample

    s = Sample.objects.create(experiment_id=fx.eid, code="S-X")

    def put(status, text="", dec=None, item=fx.visc):
        with transaction.atomic():
            return MeasurementResult.objects.create(sample=s, metric_name="점도", item_id=item, unit="cP", value_status=status,
                                                    value_text=text, value_decimal=dec)

    for status, text, dec in (("MEASURED", "", None), ("NOT_MEASURED", "", 1), ("INVALID", "x", 1)):
        with pytest.raises(IntegrityError):
            put(status, text, dec)
    with pytest.raises(IntegrityError):  # item NULL
        put("MEASURED", "1", 1, item=None)
    # 허용: GRADE·TEXT MEASURED(decimal NULL), 한계 + 한계값, 글자 NOT_MEASURED, 옛 행 5종
    for status, text, dec in (("MEASURED", "우수", None), ("BELOW_LIMIT", "<5", 5), ("NOT_MEASURED", "N/D", None),
                              ("MEASURED", "1", 1), ("NOT_MEASURED", "", None), ("BELOW_LIMIT", "", None),
                              ("ABOVE_LIMIT", "", None), ("INVALID", "", None)):
        assert put(status, text, dec)


@pytest.mark.django_db(transaction=True)
def test_0007_backfills_unlinked_results_and_is_idempotent(fx):
    """실제로 0006으로 되돌려 item NULL 결과를 만든 뒤 0007을 다시 적용한다."""
    from django.apps import apps as registry
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    from apps.catalog import services as cat
    from apps.catalog.models import MeasurementResult
    from apps.measurements.models import MeasurementItem
    from tests.integration.test_measurement_items import at_0006, legacy_result

    s = cat.register_sample(fx.w, {"experiment_id": str(fx.eid), "code": "S-1"}, meta())
    with at_0006():
        for name, unit in (("점 도", "cP"), ("드릴점도", "cP")):
            legacy_result(s, name, unit)
        before_items = MeasurementItem.objects.count()
        MigrationExecutor(connection).migrate([("catalog", "0007_result_table")])
        assert MeasurementResult.objects.filter(item__isnull=True).count() == 0
        by = {r.metric_name: r.item for r in MeasurementResult.objects.all()}
        assert by["점 도"].id == uuid_of(fx.visc) and by["드릴점도"].created_by_id is None and by["드릴점도"].kind == "NUMBER"
        n = MeasurementItem.objects.count()
        assert n == before_items + 1
        importlib.import_module("apps.catalog.migrations.0007_result_table").backfill(registry, None)
        assert MeasurementItem.objects.count() == n  # 두 번 실행해도 항목 수 불변


def uuid_of(v):
    from uuid import UUID

    return UUID(v)


def test_legacy_restore_set_links_unlinked_results():
    from apps.operations.backup import _upgrade_legacy_measurements

    recs = [
        {"model": "measurements.measurementitem", "pk": "i1", "fields": {"name": "점도", "unit": "cP", "key": "점도\x1fcp", "kind": "NUMBER"}},
        {"model": "catalog.measurementresult", "pk": "m1", "fields": {"metric_name": "점 도", "unit": " cp ", "value_status": "MEASURED"}},
        {"model": "catalog.measurementresult", "pk": "m2", "fields": {"metric_name": "드릴점도", "unit": "cP", "item": None}},
        {"model": "catalog.measurementresult", "pk": "m3", "fields": {"metric_name": "드릴 점도", "unit": "cP"}},
        {"model": "catalog.measurementresult", "pk": "m4", "fields": {"metric_name": "x", "unit": "u", "item": "i1"}},
        {"model": "catalog.measurementresult", "pk": "m5", "fields": {"metric_name": "드릴점도", "unit": "CP"}},
    ]
    out = _upgrade_legacy_measurements(recs)
    r = {x["pk"]: x["fields"] for x in out if x["model"] == "catalog.measurementresult"}
    items = [x for x in out if x["model"] == "measurements.measurementitem"]
    assert r["m1"]["item"] == "i1" and r["m4"]["item"] == "i1"
    assert r["m2"]["item"] == r["m3"]["item"] == r["m5"]["item"] != "i1" and len(items) == 2
    new = items[1]["fields"]
    assert new["key"] == "드릴점도\x1fcp" and new["kind"] == "NUMBER" and new["created_by"] is None  # 0004와 같은 키(구분자 포함)
    assert (new["name"], new["unit"]) == ("드릴점도", "cP")  # 가장 많이 쓰인 값(이름 2회, 단위 2회)
    assert r["m1"]["value_status"] == "MEASURED"


# ---- AT-112 결과 열 ----

def test_columns_template_extra_overlap_and_latest_notice(fx):
    e = cols(fx, 0, extra=[fx.gard, fx.visc])  # 템플릿과 겹치는 항목은 뺀다
    t = e["result_table"]
    assert [(c["name"], c["source"], c["kind"]) for c in t["columns"]] == [("점도", "TEMPLATE", "NUMBER"), ("외관", "TEMPLATE", "GRADE"), ("Gardner", "EXTRA", "TEXT")]
    assert t["template"] == {"template_id": str(fx.tpl), "name": "코팅 기본", "version_id": fx.v1, "version_no": 1, "latest_version_no": 1, "active": True}
    assert e["row_version"] == 1 and audit(fx.eid, "experiment.result_columns_changed")[0].after_ref == "코팅 기본 v1 +1"
    # 새 버전이 생겨도 표는 그대로, latest만 알린다
    v2 = ms().create_template_version(fx.w, fx.tpl, {"item_ids": [fx.visc]}, meta()).id
    t = view(fx.world.writer, fx.eid)["result_table"]
    assert t["template"]["version_no"] == 1 and t["template"]["latest_version_no"] == 2 and len(t["columns"]) == 3
    e = cols(fx, 1, str(v2), extra=[fx.gard])
    assert [c["name"] for c in e["result_table"]["columns"]] == ["점도", "Gardner"] and e["result_table"]["template"]["version_no"] == 2
    # 같은 내용이면 버전도 감사기록도 그대로
    n = len(audit(fx.eid, "experiment.result_columns_changed"))
    assert cols(fx, 2, str(v2), extra=[fx.gard])["row_version"] == 2 and len(audit(fx.eid, "experiment.result_columns_changed")) == n
    # 템플릿 없이 추가 항목만
    e = cols(fx, 2, None, extra=[fx.visc])
    assert e["result_table"]["template"] is None and e["result_table"]["columns"][0]["source"] == "EXTRA"


def test_columns_validation(fx):
    from apps.core.errors import NotFoundError, StateConflictError, ValidationFailedError

    def bad(version=0, **kw):
        with pytest.raises(ValidationFailedError) as e:
            cols(fx, version, **kw)
        return e.value.fields

    assert bad(extra=["00000000-0000-0000-0000-000000000000"]) == {"extra_item_ids": "존재하지 않는 항목이 있습니다."}
    assert bad(extra=[fx.gard, fx.gard]) == {"extra_item_ids": "같은 항목이 두 번 들어 있습니다."}
    off = ms().create_item(fx.w, {"name": "끔", "unit": "", "kind": "TEXT"}, meta())
    ms().update_item(fx.w, off, {"active": False}, meta())
    assert bad(extra=[str(off)]) == {"extra_item_ids": "사용 중지된 항목은 넣을 수 없습니다."}
    many = [str(ms().create_item(fx.w, {"name": f"항목{n}", "unit": "", "kind": "TEXT"}, meta())) for n in range(39)]
    assert bad(extra=many) == {"columns": "결과 열은 40개까지입니다."}  # 템플릿 2 + 39
    assert len(cols(fx, 0, extra=many[:38])["result_table"]["columns"]) == 40
    with pytest.raises(NotFoundError):
        cols(fx, 1, "00000000-0000-0000-0000-000000000000")
    with pytest.raises(StateConflictError):
        cols(fx, 99)
    off_t = ms().create_template(fx.w, {"name": "끔템플릿"}, meta())
    off_v = ms().create_template_version(fx.w, off_t, {"item_ids": [fx.gard]}, meta()).id
    ms().retire_template(fx.w, off_t, meta())
    assert bad(1, template_version_id=str(off_v)) == {"template_version_id": "사용 중지된 측정 템플릿입니다."}
    ms().retire_template(fx.w, fx.tpl, meta())  # 이미 고른 템플릿이 중지돼도 유지·재저장은 허용
    assert cols(fx, 1, extra=[fx.gard])["row_version"] == 2


def test_too_many_extra_items_is_422_before_any_lookup(fx):
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError) as e:
        cols(fx, 0, extra=["not-a-uuid"] * 41)  # 파싱·조회 전에 개수만 본다
    assert e.value.fields == {"columns": "결과 열은 40개까지입니다."}


def test_copy_and_load_drop_inactive_template_and_items(fx, world):
    extra_off = ms().create_item(fx.w, {"name": "끔항목", "unit": "", "kind": "TEXT"}, meta())
    cols(fx, 0, extra=[fx.gard, str(extra_off)])
    ms().update_item(fx.w, extra_off, {"active": False}, meta())
    new = make(world.writer, world, copy_from=str(fx.eid))
    assert [c["name"] for c in view(world.writer, new)["result_table"]["columns"]] == ["점도", "외관", "Gardner"]  # 중지된 추가 항목은 빠진다
    ms().retire_template(fx.w, fx.tpl, meta())
    new2 = make(world.writer, world, copy_from=str(fx.eid))
    t = view(world.writer, new2)["result_table"]
    assert t["template"] is None and [c["name"] for c in t["columns"]] == ["Gardner"]
    new3 = make(world.writer, world)
    r = ex().load_from(fx.w, new3, fx.eid, 0, meta())
    assert r["columns_dropped"] == ["코팅 기본 v1", "끔항목"] and r["columns_kept"] is False
    assert r["experiment"]["result_table"]["template"] is None


def test_removing_a_column_with_values_is_refused_until_cleared(fx):
    from apps.core.errors import ValidationFailedError

    cols(fx, 0, extra=[fx.gard])
    cells(fx, 1, (0, fx.visc, "10"), (1, fx.gard, "Z6"))
    with pytest.raises(ValidationFailedError) as e:
        cols(fx, 2, extra=[])
    assert e.value.fields == {"columns": "값이 들어 있는 열은 뺄 수 없습니다: Gardner (단위 없음)"}
    with pytest.raises(ValidationFailedError) as e:
        cols(fx, 2, None, extra=[fx.gard])
    assert e.value.fields == {"columns": "값이 들어 있는 열은 뺄 수 없습니다: 점도 (cP)"}
    cells(fx, 2, (1, fx.gard, None))
    assert len(cols(fx, 3, extra=[])["result_table"]["columns"]) == 2


def test_copy_from_and_load_from_copy_columns(fx, world):
    from apps.catalog import services as cat

    cols(fx, 0, extra=[fx.gard])
    new = make(world.writer, world, copy_from=str(fx.eid))
    t = view(world.writer, new)["result_table"]
    assert t["template"]["version_id"] == fx.v1 and [c["name"] for c in t["columns"]] == ["점도", "외관", "Gardner"]
    # 값이 있는 대상은 열을 그대로 둔다
    other = make(world.writer, world)
    cat.record_execution(fx.w, {"experiment_id": str(other), "executed_date": "2026-04-01"}, meta())
    run = view(world.writer, other)["runs"][0]["id"]
    res().put_columns(fx.w, other, {"template_version_id": None, "extra_item_ids": [fx.gard]}, 1, meta())  # 실행 뒤 버전 2
    res().save_cells(fx.w, other, {"cells": [{"run_id": run, "item_id": fx.gard, "value": "Z6"}]}, 2, meta())
    r = ex().load_from(fx.w, other, fx.eid, 3, meta())
    assert r["columns_kept"] is True and [c["name"] for c in r["experiment"]["result_table"]["columns"]] == ["Gardner"]
    fresh = make(world.writer, world)
    assert ex().load_from(fx.w, fresh, fx.eid, 0, meta())["columns_kept"] is False
    assert len(view(world.writer, fresh)["result_table"]["columns"]) == 3


# ---- AT-113 셀 해석·저장 ----

def test_interpret_table():
    from decimal import Decimal as D

    i = res().interpret
    for raw, want in (("10.7", ("MEASURED", D("10.7"))), ("-0.5", ("MEASURED", D("-0.5"))), ("1e3", ("MEASURED", D("1e3"))),
                      ("１０", ("MEASURED", D(10))), ("<5", ("BELOW_LIMIT", D(5))), ("< 5", ("BELOW_LIMIT", D(5))),
                      ("<=5", ("BELOW_LIMIT", D(5))), ("≤5", ("BELOW_LIMIT", D(5))), ("＜5", ("BELOW_LIMIT", D(5))),
                      (">5", ("ABOVE_LIMIT", D(5))), ("≥ 5", ("ABOVE_LIMIT", D(5))), (">=5", ("ABOVE_LIMIT", D(5))),
                      ("N/D", ("NOT_MEASURED", None)), ("측정불가", ("NOT_MEASURED", None)), ("-", ("NOT_MEASURED", None)),
                      ("10±1", ("NOT_MEASURED", None)), ("<abc", ("NOT_MEASURED", None)), ("NaN", ("NOT_MEASURED", None)),
                      ("1,000", ("NOT_MEASURED", None)), ("1_000", ("NOT_MEASURED", None)), ("<1_0", ("NOT_MEASURED", None)),
                      ("≦5", ("BELOW_LIMIT", D(5))), ("≧5", ("ABOVE_LIMIT", D(5))),
                      ("99999999999999999", ("MEASURED", D("99999999999999999")))):
        assert i("NUMBER", [], raw) == want, raw
    for raw in ("우수", "보통", "A+"):
        assert i("GRADE", ["우수"], raw) == ("MEASURED", None)
    for raw in ("Z6", "G~H", "10"):
        assert i("TEXT", [], raw) == ("MEASURED", None)


def test_save_cells_raw_rows_status_and_empty_cleanup(fx):
    from apps.catalog.models import MeasurementResult, Sample

    cols(fx, 0)
    e = cells(fx, 1, (0, fx.visc, "１０"))
    s = Sample.objects.get(execution_id=fx.runs[0])
    assert s.code == "R1" and s.experiment_id == fx.eid and e["runs"][0]["has_results"] and not e["runs"][1]["has_results"]
    assert e["result_table"]["cells"] == {fx.runs[0]: {fx.visc: {"value": "１０", "status": "MEASURED"}}}  # 원문 그대로
    m = MeasurementResult.objects.get(sample=s)
    assert (m.metric_name, m.unit, m.item_id, m.value_decimal) == ("점도", "cP", uuid_of(fx.visc), 10)
    # 같은 셀 다시 저장 = 같은 행 갱신, 상태도 바뀜
    for v, want, version in (("<5", "BELOW_LIMIT", 2), ("N/D", "NOT_MEASURED", 3), ("10", "MEASURED", 4)):
        e = cells(fx, version, (0, fx.visc, v))
        assert e["result_table"]["cells"][fx.runs[0]][fx.visc] == {"value": v, "status": want}
        assert MeasurementResult.objects.filter(sample=s).count() == 1 and MeasurementResult.objects.get(sample=s).value_status == want
    # 원문이 같으면 버전 그대로, 공백만은 빈칸
    assert cells(fx, 5, (0, fx.visc, " 10 "))["row_version"] == 5
    assert cells(fx, 5, (1, fx.visc, "   "))["row_version"] == 5 and not Sample.objects.filter(execution_id=fx.runs[1]).exists()
    # 비우면 행 삭제, 모두 비면 시료도 삭제
    e = cells(fx, 5, (0, fx.visc, None))
    assert not MeasurementResult.objects.exists() and not Sample.objects.filter(execution_id=fx.runs[0]).exists()
    assert e["result_table"]["cells"] == {} and not e["runs"][0]["has_results"]
    ev = audit(fx.eid, "experiment.results_changed")
    from apps.catalog.models import Experiment

    t = Experiment.objects.get(id=fx.eid).code + "#1"  # 행 전체 이름(A-82)
    assert ev[0].before_ref == f"{t} 점도:-" and ev[0].after_ref == f"{t} 점도:１０" and ev[-1].after_ref == f"{t} 점도:-"
    assert ev[1].before_ref == f"{t} 점도:１０" and ev[1].after_ref == f"{t} 점도:<5"


def test_grade_and_text_are_free_text(fx):
    cols(fx, 0, extra=[fx.gard])
    e = cells(fx, 1, (0, fx.look, "보통"), (0, fx.gard, "G~H"), (1, fx.look, "우수"))
    c = e["result_table"]["cells"]
    assert c[fx.runs[0]][fx.look] == {"value": "보통", "status": "MEASURED"} and c[fx.runs[0]][fx.gard]["value"] == "G~H"
    assert e["row_version"] == 2  # 여러 셀 한 번에 = 버전 한 번


def test_save_cells_validation_and_atomicity(fx):
    from apps.catalog.models import MeasurementResult
    from apps.core.errors import NotFoundError, StateConflictError, ValidationFailedError

    cols(fx, 0)

    def bad(version, items=None, data=None):
        with pytest.raises(ValidationFailedError) as e:
            if data is not None:
                res().save_cells(fx.w, fx.eid, data, version, meta())
            else:
                cells(fx, version, *items)
        return e.value.fields

    assert bad(1, [(0, fx.visc, "1" * 51)]) == {"cells.0": "50자 이내로 입력하세요."}
    assert bad(1, [(0, fx.visc, "1"), (1, fx.gard, "x")]) == {"cells.1": "이 실험의 결과 열이 아닙니다."}
    assert bad(1, [(0, fx.visc, "1"), (0, fx.visc, "2")]) == {"cells": "같은 칸이 두 번 들어 있습니다."}  # 아무것도 저장 안 됨
    assert bad(1, data={"cells": []}) == {"cells": "1~200개를 보내세요."}
    assert bad(1, data={"cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": 5}]}) == {"cells.0": "글자로 입력하세요."}
    assert not MeasurementResult.objects.exists() and view(fx.world.writer, fx.eid)["row_version"] == 1
    with pytest.raises(NotFoundError):
        res().save_cells(fx.w, fx.eid, {"cells": [{"run_id": "00000000-0000-0000-0000-000000000000", "item_id": fx.visc, "value": "1"}]}, 1, meta())
    with pytest.raises(StateConflictError):
        cells(fx, 0, (0, fx.visc, "1"))  # 낡은 버전
    assert not MeasurementResult.objects.exists()
    # 200개 OK(차시 2개 x 열 2개는 4칸뿐이라 같은 값 200번은 중복 → 201개만 확인)
    assert bad(1, data={"cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": str(n)} for n in range(201)]}) == {"cells": "1~200개를 보내세요."}


def test_same_request_key_replays_and_different_body_conflicts(fx):
    from apps.catalog.models import MeasurementResult
    from apps.core.errors import IdempotencyMismatchError

    cols(fx, 0)
    m = meta("cells-once")
    d = {"cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": "7"}]}
    first = res().save_cells(fx.w, fx.eid, d, 1, m)
    assert res().save_cells(fx.w, fx.eid, d, 1, m)["row_version"] == first["row_version"] == 2
    assert MeasurementResult.objects.count() == 1
    with pytest.raises(IdempotencyMismatchError):
        res().save_cells(fx.w, fx.eid, {"cells": [{"run_id": fx.runs[0], "item_id": fx.visc, "value": "8"}]}, 1, m)


def test_old_endpoint_guard_and_unknown_item_is_422(fx):
    from apps.catalog import services as cat
    from apps.catalog.models import MeasurementResult, Sample
    from apps.core.errors import ValidationFailedError
    from apps.measurements.models import MeasurementItem

    cols(fx, 0)
    cells(fx, 1, (0, fx.visc, "1"))
    table_sample = Sample.objects.get(execution_id=fx.runs[0])
    assert table_sample.is_table
    with pytest.raises(ValidationFailedError) as e:
        cat.record_measurement(fx.w, {"sample_id": str(table_sample.id), "metric_name": "점도", "value": "2", "unit": "cP", "value_status": "MEASURED"}, meta())
    assert e.value.fields == {"sample_id": "결과 표 시료에는 결과 표로 입력하세요."}
    s = cat.register_sample(fx.w, {"experiment_id": str(fx.eid), "code": "S-1"}, meta())
    n = MeasurementItem.objects.count()
    with pytest.raises(ValidationFailedError) as e:
        cat.record_measurement(fx.w, {"sample_id": str(s), "metric_name": "모르는", "value": "2", "unit": "zz", "value_status": "MEASURED"}, meta())
    assert e.value.fields == {"metric_name": "측정 항목에 없는 이름·단위입니다. 측정 템플릿 화면에서 항목을 먼저 만드세요."}
    assert MeasurementItem.objects.count() == n  # 마스터에 자동으로 만들지 않는다
    mid = cat.record_measurement(fx.w, {"sample_id": str(s), "metric_name": "점 도", "value": "2", "unit": " cp ", "value_status": "MEASURED"}, meta())
    assert str(MeasurementResult.objects.get(id=mid).item_id) == fx.visc
    sm = cat.list_samples(fx.w, fx.eid)
    assert [x["code"] for x in sm] == ["R1", "S-1"] and sm[0]["measurements"][0]["item_id"] == fx.visc


def test_table_sample_is_explicit_and_never_collides_with_legacy_codes(fx):
    from apps.catalog.models import MeasurementResult, Sample
    from apps.core.errors import StateConflictError

    cols(fx, 0)
    # 옛 R2(차시 없음)가 있어도 차시 2 표 저장은 500 없이 다른 코드를 쓴다
    Sample.objects.create(experiment_id=fx.eid, code="R2")
    e = cells(fx, 1, (1, fx.visc, "7"))
    t2 = Sample.objects.get(execution_id=fx.runs[1], is_table=True)
    assert t2.code == "R2-T" and e["result_table"]["cells"][fx.runs[1]][fx.visc]["value"] == "7"
    # 옛 R1이 차시 1에 붙어 있고 같은 항목 결과가 둘: 표 저장은 건드리지 않고, 표 시료는 따로 생긴다
    legacy = Sample.objects.create(experiment_id=fx.eid, execution_id=fx.runs[0], code="R1")
    Sample.objects.create(experiment_id=fx.eid, code="R1-T")  # 다음 후보도 차지돼 있으면 R1-T2
    for v in ("1", "2"):
        MeasurementResult.objects.create(sample=legacy, item_id=fx.visc, metric_name="점도", unit="cP", value_text=v, value_decimal=v, value_status="MEASURED")
    e = cells(fx, 2, (0, fx.visc, "9"), (0, fx.look, "우수"))
    assert Sample.objects.get(execution_id=fx.runs[0], is_table=True).code == "R1-T2"
    assert legacy.measurements.count() == 2 and not legacy.is_table
    assert e["result_table"]["cells"][fx.runs[0]][fx.visc]["value"] == "9"
    cells(fx, 3, (0, fx.visc, "10"))  # 두 번째 저장은 같은 행 갱신
    assert Sample.objects.get(execution_id=fx.runs[0], is_table=True).measurements.filter(item_id=fx.visc).count() == 1
    # 옛 시료(R1)가 붙은 차시는 삭제 409, 표용 시료만 있는 차시 2는 삭제 200
    with pytest.raises(StateConflictError):
        ex().delete_run(fx.w, fx.eid, fx.runs[0], 4, meta())
    assert legacy.measurements.count() == 2
    e = ex().delete_run(fx.w, fx.eid, fx.runs[1], 4, meta())
    assert [r["id"] for r in e["runs"]] == [fx.runs[0]] and not Sample.objects.filter(id=t2.id).exists()


def test_register_sample_rejects_codes_the_result_table_uses(fx):
    from apps.catalog import services as cat
    from apps.core.errors import ValidationFailedError

    for code in ("R1", "r2", "R10-T", "R3-T2"):
        with pytest.raises(ValidationFailedError) as e:
            cat.register_sample(fx.w, {"experiment_id": str(fx.eid), "code": code}, meta())
        assert "code" in e.value.fields
    for code in ("R-1", "RX", "R1-X", "S-R1"):
        assert cat.register_sample(fx.w, {"experiment_id": str(fx.eid), "code": code}, meta())


def link_runs(fx):
    """fx의 차시 둘에 새 배합 하나(상도 표)를 붙이고 비교 표 조회 함수 pv(actor, *item_ids)와 배합 ID를 돌려준다."""
    from apps.analytics import comparisons as cmp
    from apps.catalog import services as cat
    from apps.catalog.models import ExecutionFormulation, FormulationVersion
    from tests.integration.test_formulation_tables import issue, new_table

    t = new_table(fx.world, "상도", "상도", "U")
    r = issue(fx.world, t["id"])
    fid = r.get("formulation_id") or r["id"]
    v = cat.create_formulation_version(fx.w, fid, {"registration_status": "REFERENCE_ONLY"}, meta())
    for run in fx.runs:
        ExecutionFormulation.objects.create(execution_id=run, slot_id="s1", formulation_version=FormulationVersion.objects.get(id=v.id))

    def pv(actor, *items):
        return cmp.pivot(actor, cmp.clean({"formulation_ids": [str(fid)], "item_ids": list(items), "excluded_run_ids": [], "manual_rows": []}))

    return pv


def test_pivot_summary_uses_only_decimals_and_survives_text_values(fx):
    cols(fx, 0, extra=[fx.gard])
    cells(fx, 1, (0, fx.visc, "10.7"), (1, fx.visc, "<5"), (0, fx.gard, "Z6"), (0, fx.look, "우수"))
    pv = link_runs(fx)
    p = pv(fx.w, fx.visc, fx.gard, fx.look)
    assert p["summary"] == {fx.visc: {"count": 1, "min": "10.7", "max": "10.7", "mean": "10.7"}}  # 한계 표기·글자·등급은 요약에서 뺀다
    assert p["rows"][0]["cells"][fx.gard]["value"] == "Z6" and p["rows"][1]["cells"][fx.visc]["status"] == "BELOW_LIMIT"
    cells(fx, 2, (1, fx.visc, "N/D"))
    p = pv(fx.w, fx.visc)
    assert p["summary"][fx.visc]["count"] == 1 and p["rows"][1]["cells"][fx.visc]["status"] == "NOT_MEASURED"
