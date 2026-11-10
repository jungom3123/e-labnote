"""T30 — FR-030, FR-029 / AT-107: 번호 입력 문법·배합 연결 명령·차시 삭제·자동완성."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_experiments import audit, ex, make, view
from tests.integration.test_formulation_tables import issue, new_table
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def add_version(world, formulation_id):
    from apps.catalog import services as cat

    return cat.create_formulation_version(actor_for(world.writer), formulation_id, {"registration_status": "REFERENCE_ONLY"}, meta())


@pytest.fixture
def fx(world):
    """표 U(상도) 5행, L(하도) 3행. 각 행에 버전 1."""
    up, low = new_table(world, "상도", "상도", "U"), new_table(world, "하도", "하도", "L")
    rows = {"U": [issue(world, up["id"]) for _ in range(5)], "L": [issue(world, low["id"]) for _ in range(3)]}
    for r in rows["U"] + rows["L"]:
        add_version(world, r["id"] if "id" in r else r["formulation_id"])
    return type("F", (), {"world": world, "up": up["id"], "low": low["id"], "rows": rows})


def two_slot_experiment(fx):
    w = fx.world.writer
    eid = make(w, fx.world, work_date="2026-04-01")
    e = ex().put_slots(actor_for(w), eid, {"slots": [{"id": "s1", "name": "상도"}, {"name": "하도"}]}, 0, meta())
    return eid, e["slots"][0]["id"], e["slots"][1]["id"]


def link(fx, eid, slot, version, **data):
    return ex().link_formulations(actor_for(fx.world.writer), eid, {"slot_id": slot, **data}, version, meta())


# ---- parse_entries (순수 함수) ----

def test_parse_entries_grammar():
    p = ex().parse_entries
    assert [(e.left, e.right) for e in p("PAM-U-001, PAM-U-003")] == [("PAM-U-001", None), ("PAM-U-003", None)]
    assert [(e.left, e.right) for e in p("PAM-U-001~003; 1-3\n1~PAM-U-3")] == [("PAM-U-001", "003"), ("1", "3"), ("1", "PAM-U-3")]
    assert [(e.left, e.right) for e in p("PAM - U - 001，# 21，F6〜8")] == [("PAM-U-001", None), ("#21", None), ("F6", "8")]  # 전각 쉼표·파도표
    assert [e.left for e in p(" , ;;\n")] == []
    assert [(e.left, e.right) for e in p("2")] == [("2", None)]
    assert [(e.left, e.right) for e in p("PAM-U-003~")] == [("PAM-U-003", "")]


# ---- 번호 해석·넣기 ----

def test_range_and_unresolved_and_fill_order(fx):
    eid, s1, s2 = two_slot_experiment(fx)
    code = lambda n: f"P-1-U-{n:03d}"  # noqa: E731
    r = link(fx, eid, s1, 1, text=f"{code(1)}~{code(5)}, P-1-U-009, nope")
    assert [u["reason"] for u in r["unresolved"]] == ["NOT_FOUND", "NOT_FOUND"]
    e = r["experiment"]
    assert [x["run_no"] for x in e["runs"]] == [1, 2, 3, 4, 5] and e["row_version"] == 2
    assert [x["formulations"][s1]["code"] for x in e["runs"]] == [code(i) for i in range(1, 6)]
    assert len(e["warnings"]) == 5 and e["runs"][0]["label"] == f"{code(1)} / —"
    # 하도 칸: 같은 배합 중복 허용, 기존 차시를 채운 뒤 새 차시
    r = link(fx, eid, s2, 2, text="P-1-L-001, p-1-l-001; P-1-L-002", table_id=fx.low)
    assert [x["formulations"][s2]["code"] for x in r["experiment"]["runs"][:3]] == ["P-1-L-001", "P-1-L-001", "P-1-L-002"]
    # 숫자 범위는 기준 표 필요
    assert link(fx, eid, s2, 3, text="1-2")["unresolved"][0]["reason"] == "NEED_TABLE"
    r = link(fx, eid, s2, 3, text="1~2", table_id=fx.low)
    assert [x["formulations"][s2]["code"] for x in r["experiment"]["runs"][3:5]] == ["P-1-L-001", "P-1-L-002"]
    assert audit(eid, "experiment.formulation_linked")


def test_bad_range_missing_member_and_nothing_resolved_changes_nothing(fx):
    eid, s1, _ = two_slot_experiment(fx)
    r = link(fx, eid, s1, 1, text="P-1-U-003~P-1-U-001, 1~99", table_id=fx.up)
    assert [u["reason"] for u in r["unresolved"]] == ["BAD_RANGE", "BAD_RANGE"] and r["experiment"]["row_version"] == 1
    assert audit(eid, "experiment.formulation_linked") == []
    m = new_table(fx.world, "빈틈", "x", "M")
    for n in (1, 3):  # 002가 비어 있다
        add_version(fx.world, issue(fx.world, m["id"], serial=n)["formulation_id"])
    r = link(fx, eid, s1, 1, text="P-1-M-001~P-1-M-003")
    assert [(u["text"], u["reason"]) for u in r["unresolved"]] == [("P-1-M-002", "NOT_FOUND")] and len(r["experiment"]["runs"]) == 2


def test_no_version_other_project_and_limits(fx):
    from apps.core.errors import ValidationFailedError
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    eid, s1, _ = two_slot_experiment(fx)
    bare = issue(fx.world, fx.up)  # 번호만(버전 없음)
    r = link(fx, eid, s1, 1, text=bare["code"])
    assert r["unresolved"][0]["reason"] == "NO_VERSION" and r["experiment"]["runs"] == []
    other = create_project(actor_for(fx.world.admin), ProjectInput("P-9", "다른"), meta())
    from apps.imports import table
    from apps.catalog import services as cat

    t = table.create_table(actor_for(fx.world.writer), other, {"name": "T", "role": "x", "code": "Z"}, meta())
    foreign = table.issue_formulation(actor_for(fx.world.writer), t["id"], {}, meta())
    cat.create_formulation_version(actor_for(fx.world.writer), foreign["formulation_id"], {"registration_status": "REFERENCE_ONLY"}, meta())
    assert link(fx, eid, s1, 1, text="P-9-Z-001")["unresolved"][0]["reason"] == "NOT_FOUND"
    assert link(fx, eid, s1, 1, formulation_ids=[foreign["formulation_id"]])["unresolved"][0]["reason"] == "NOT_FOUND"
    for bad in ({"text": "a", "formulation_ids": [str(fx.rows["U"][0]["formulation_id"])]}, {"text": ""}, {"text": ", ".join(["P-1-U-001"] * 101)},
                {"run_id": None, "clear": True}):
        with pytest.raises(ValidationFailedError):
            link(fx, eid, s1, 1, **bad)
    with pytest.raises(ValidationFailedError):
        ex().link_formulations(actor_for(fx.world.writer), eid, {"slot_id": "nope", "text": "P-1-U-001"}, 1, meta())


def test_version_is_pinned_and_run_scoped_replace_and_clear(fx):
    from apps.core.errors import ValidationFailedError

    eid, s1, _ = two_slot_experiment(fx)
    f1 = fx.rows["U"][0]["formulation_id"]
    link(fx, eid, s1, 1, formulation_ids=[f1])
    add_version(fx.world, f1)  # 새 버전
    e = view(fx.world.writer, eid)
    cell = e["runs"][0]["formulations"][s1]
    assert (cell["version_no"], cell["latest_version_no"]) == (1, 2)
    run_id = e["runs"][0]["id"]
    e = link(fx, eid, s1, 2, formulation_ids=[f1], run_id=run_id)["experiment"]  # 다시 놓으면 최신으로
    assert e["runs"][0]["formulations"][s1]["version_no"] == 2
    with pytest.raises(ValidationFailedError):  # 차시 한 칸에는 하나만
        link(fx, eid, s1, 3, text="P-1-U-001, P-1-U-002", run_id=run_id)
    assert view(fx.world.writer, eid)["row_version"] == 3
    e = link(fx, eid, s1, 3, run_id=run_id, clear=True)["experiment"]
    assert e["runs"][0]["formulations"][s1] is None and audit(eid, "experiment.formulation_unlinked")
    from apps.core.errors import NotFoundError

    with pytest.raises(NotFoundError):
        link(fx, eid, s1, 4, run_id="00000000-0000-0000-0000-000000000000", clear=True)


def test_runs_with_values_can_swap_formulation_and_be_deleted_but_old_samples_lock(fx):
    """AT-116 (A-80): 값 있는 차시의 배합 교체·비우기 200(값 유지), 표용 시료만 있으면 삭제 200, 옛 시료·로트가 있으면 삭제 409."""
    from apps.catalog import results, services as cat
    from apps.catalog.models import ExecutionFormulation, MeasurementResult, Sample
    from apps.core.errors import StateConflictError, ValidationFailedError
    from apps.measurements import services as ms

    w, a = fx.world.writer, actor_for(fx.world.writer)
    eid, s1, s2 = two_slot_experiment(fx)
    link(fx, eid, s1, 1, text="P-1-U-001~P-1-U-003")
    r1, r2, r3 = (x["id"] for x in view(w, eid)["runs"])
    visc = ms.create_item(a, {"name": "점도", "unit": "cP", "kind": "NUMBER"}, meta())
    gard = ms.create_item(a, {"name": "Gardner", "unit": "", "kind": "TEXT"}, meta())
    results.put_columns(a, eid, {"template_version_id": None, "extra_item_ids": [str(visc), str(gard)]}, 2, meta())
    results.save_cells(a, eid, {"cells": [{"run_id": r1, "item_id": str(visc), "value": "5"}, {"run_id": r1, "item_id": str(gard), "value": "Z6"}]}, 3, meta())
    f_u2 = fx.rows["U"][1]["formulation_id"]
    e = link(fx, eid, s1, 4, formulation_ids=[f_u2], run_id=r1)["experiment"]  # 교체 200
    assert e["runs"][0]["formulations"][s1]["code"] == "P-1-U-002" and set(e["result_table"]["cells"][r1]) == {str(visc), str(gard)}
    assert audit(eid, "experiment.formulation_linked")[-1].after_ref.endswith("(결과 유지)")
    e = link(fx, eid, s1, 5, run_id=r1, clear=True)["experiment"]  # 비우기 200
    assert e["runs"][0]["formulations"][s1] is None and len(e["result_table"]["cells"][r1]) == 2
    e = ex().delete_run(a, eid, r1, 6, meta())  # 표용 시료만 있는 차시 삭제 200
    assert [x["run_no"] for x in e["runs"]] == [2, 3]
    assert not Sample.objects.filter(code="R1").exists() and not MeasurementResult.objects.exists()
    assert not ExecutionFormulation.objects.filter(execution_id=r1).exists()
    assert audit(eid, "experiment.run_deleted")[-1].before_ref.endswith("(결과 2개)")
    e = link(fx, eid, s1, 7, text="P-1-U-004")["experiment"]
    assert [x["run_no"] for x in e["runs"]] == [2, 3, 1 + 3]  # 지운 1은 다시 쓰지 않는다
    # 옛 시료(S-1)가 붙은 차시: 배합 교체 200, 삭제 409
    cat.register_sample(a, {"experiment_id": str(eid), "execution_id": r2, "code": "S-1"}, meta())
    f_l = fx.rows["L"][0]["formulation_id"]
    link(fx, eid, s2, 8, formulation_ids=[f_l], run_id=r2)
    link(fx, eid, s1, 9, formulation_ids=[f_u2], run_id=r2)
    with pytest.raises(StateConflictError, match="옛 시료나 로트 기록이 있는 차시는 지울 수 없습니다."):
        ex().delete_run(a, eid, r2, 10, meta())
    e = ex().delete_run(a, eid, r3, 10, meta())
    assert [x["run_no"] for x in e["runs"]] == [2, 4]
    with pytest.raises(ValidationFailedError):  # 칸을 지우려는데 배합이 들어 있음
        ex().put_slots(a, eid, {"slots": [{"id": s1, "name": "상도"}]}, 11, meta())
    # 같은 요청키 재전송은 차시를 늘리지 않는다
    m = meta("link-once")
    for _ in range(2):
        ex().link_formulations(a, eid, {"slot_id": s1, "text": "P-1-U-005"}, 11, m)
    assert len(view(w, eid)["runs"]) == 3


def test_old_execution_endpoint_puts_formulation_in_first_slot(fx):
    from apps.catalog import services as cat

    w, a = fx.world.writer, actor_for(fx.world.writer)
    eid, s1, _ = two_slot_experiment(fx)
    fv = cat.list_formulation_versions(a, fx.rows["U"][0]["formulation_id"])[0]["id"]
    ex_id = cat.record_execution(a, {"experiment_id": str(eid), "executed_date": "2026-04-02", "formulation_version_id": fv}, meta())
    e = view(w, eid)
    assert [(r["id"], r["run_no"]) for r in e["runs"]] == [(str(ex_id), 1)] and e["runs"][0]["formulations"][s1]["code"] == "P-1-U-001"


def test_formulation_autocomplete(fx):
    a = actor_for(fx.world.writer)
    rows = ex().list_project_formulations(a, fx.world.project, "p-1-u")
    assert [r["code"] for r in rows] == [f"P-1-U-00{i}" for i in range(1, 6)] and rows[0]["table_code"] == "U"
    assert rows[0]["latest_version_no"] == 1 and rows[0]["table_role"] == "상도"
    assert [r["code"] for r in ex().list_project_formulations(a, fx.world.project, "", fx.low)] == [f"P-1-L-00{i}" for i in range(1, 4)]
    assert len(ex().list_project_formulations(a, fx.world.project, "P-1")) == 8
    bare = issue(fx.world, fx.up)
    got = [r for r in ex().list_project_formulations(a, fx.world.project, bare["code"])]
    assert got[0]["latest_version_id"] is None


def test_migration_0006_forward_converts_legacy_rows(fx):
    """옛 형태 행(차시 번호 0, 실험 DRAFT)에 이관 함수를 돌려 번호·칸·상태를 확인한다."""
    import importlib

    from django.apps import apps

    from apps.catalog import services as cat
    from apps.catalog.models import ExecutionFormulation, ExecutionRecord, Experiment

    a = actor_for(fx.world.writer)
    eid, _, _ = two_slot_experiment(fx)
    fv = cat.list_formulation_versions(a, fx.rows["U"][0]["formulation_id"])[0]["id"]
    for n, d in enumerate(("2026-04-03", "2026-04-02"), start=1):  # 옛 행은 번호가 없다(제약이 걸린 지금은 임시 음수)
        ExecutionRecord.objects.create(experiment_id=eid, executed_date=d, formulation_version_id=fv, created_by_id=fx.world.writer.id, run_no=-n)
    ExecutionFormulation.objects.all().delete()
    importlib.import_module("apps.catalog.migrations.0006_experiment_page").forward(apps, None)
    runs = list(ExecutionRecord.objects.filter(experiment_id=eid).order_by("run_no"))
    assert [(r.run_no, str(r.executed_date)) for r in runs] == [(1, "2026-04-02"), (2, "2026-04-03")]
    assert set(ExecutionFormulation.objects.values_list("slot_id", flat=True)) == {"s1"} and ExecutionFormulation.objects.count() == 2
    e = Experiment.objects.get(id=eid)
    assert e.status == "SUBMITTED" and e.run_seq == 2


def test_run_scoped_link_reports_the_real_resolution_error(fx):
    from apps.core.errors import ValidationFailedError

    eid, s1, _ = two_slot_experiment(fx)
    link(fx, eid, s1, 1, text="P-1-U-001")
    run_id = view_runs(fx, eid)[0]["id"]
    with pytest.raises(ValidationFailedError) as err:
        link(fx, eid, s1, 2, text="P-1-U-099", run_id=run_id)
    assert "P-1-U-099" in err.value.fields["entries"] and "없는 배합번호" in err.value.fields["entries"]


def view_runs(fx, eid):
    return ex().get_experiment(actor_for(fx.world.writer), eid)["runs"]
