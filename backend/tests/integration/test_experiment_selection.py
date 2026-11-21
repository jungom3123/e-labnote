"""T48-d — FR-030, FR-029 / AT-226·AT-227: 칸과 배합표의 연결, 배합 선택 반영 명령(PUT /experiments/{id}/formulations)."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_experiments import audit, ex, make, view
from tests.integration.test_formulation_tables import issue, new_table
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def fid(row):
    return row["id"] if "id" in row else row["formulation_id"]


@pytest.fixture
def fx(world):
    """상도(U) 3행, 하도(L) 2행. 각 행에 버전 1."""
    from apps.catalog import services as cat

    up, low = new_table(world, "상도", "상도", "U"), new_table(world, "하도", "하도", "L")
    rows = {"U": [fid(issue(world, up["id"])) for _ in range(3)], "L": [fid(issue(world, low["id"])) for _ in range(2)]}
    for f in rows["U"] + rows["L"]:
        cat.create_formulation_version(actor_for(world.writer), f, {"registration_status": "REFERENCE_ONLY"}, meta())
    eid = make(world.writer, world, work_date="2026-04-01")
    return type("F", (), {"world": world, "eid": eid, "U": rows["U"], "L": rows["L"], "up": up["id"], "low": low["id"]})


def pick(fx, ids, key=None, eid=None, user=None):
    e = view(fx.world.writer, eid or fx.eid)
    return ex().select_formulations(actor_for(user or fx.world.writer), eid or fx.eid, {"formulation_ids": list(ids)}, e["row_version"], meta(key))


def codes(e):
    return [[c["code"] if c else None for c in r["formulations"].values()] for r in e["runs"]]


def put_value(fx, e, run):
    """그 행에 결과 값 하나(표용 시료)를 만든다."""
    from apps.measurements import services as ms
    from apps.catalog import results

    w = actor_for(fx.world.writer)
    item = ms.create_item(w, {"name": "점도", "unit": "cP", "kind": "NUMBER"}, meta())
    e = view(fx.world.writer, fx.eid)
    results.put_columns(w, fx.eid, {"template_version_id": None, "extra_item_ids": [str(item)]}, e["row_version"], meta())
    e = view(fx.world.writer, fx.eid)
    results.save_cells(w, fx.eid, {"cells": [{"run_id": run, "item_id": str(item), "value": "5"}]}, e["row_version"], meta())


def test_first_pick_creates_linked_slot_and_rows_with_one_bump(fx):
    before = view(fx.world.writer, fx.eid)["row_version"]
    e = pick(fx, fx.U[:2])
    assert e["slots"] == [{"id": "s1", "name": "상도", "table_id": fx.up}]
    assert [r["run_no"] for r in e["runs"]] == [1, 2] and e["row_version"] == before + 1
    assert audit(fx.eid, "experiment.slots_changed") and audit(fx.eid, "experiment.formulation_linked")


def test_second_table_gets_its_own_slot_and_existing_slot_is_reused_after_rename(fx):
    pick(fx, fx.U[:2])
    e = pick(fx, fx.U[:2] + fx.L[:1])
    assert [s["name"] for s in e["slots"]] == ["상도", "하도"] and len(e["runs"]) == 2
    assert e["runs"][0]["formulations"][e["slots"][1]["id"]]["code"] == "P1-L-001"
    w = actor_for(fx.world.writer)
    ex().put_slots(w, fx.eid, {"slots": [{"id": e["slots"][0]["id"], "name": "상"}, {"id": e["slots"][1]["id"], "name": "하"}]}, e["row_version"], meta())
    e = view(fx.world.writer, fx.eid)
    assert [s["table_id"] for s in e["slots"]] == [fx.up, fx.low]  # 이름을 고쳐도 연결이 남는다
    e = pick(fx, fx.U + fx.L[:1])
    assert len(e["slots"]) == 2 and e["runs"][2]["formulations"][e["slots"][0]["id"]]["code"] == "P1-U-003"


def test_unlinked_slot_named_like_table_or_empty_is_adopted(fx):
    from apps.catalog.models import Experiment

    Experiment.objects.filter(id=fx.eid).update(slots=[{"id": "s1", "name": "하도"}, {"id": "s2", "name": ""}])
    e = pick(fx, fx.L[:1] + fx.U[:1])
    assert [(s["name"], s["table_id"]) for s in e["slots"]] == [("하도", fx.low), ("상도", fx.up)]  # 새 칸 없이 둘 다 이음


def test_removing_one_formulation_deletes_whole_row_with_results(fx):
    from apps.catalog.models import MeasurementResult

    e = pick(fx, fx.U[:2] + fx.L[:2])  # No.1 U1+L1, No.2 U2+L2
    put_value(fx, e, e["runs"][1]["id"])
    assert MeasurementResult.objects.count() == 1
    e = pick(fx, fx.U[:2] + fx.L[:1])  # L2만 뺀다 -> U2가 남아도 No.2 통째로 삭제
    assert [r["run_no"] for r in e["runs"]] == [1] and MeasurementResult.objects.count() == 0
    deleted = audit(fx.eid, "experiment.run_deleted")
    assert len(deleted) == 1 and "(결과 1개)" in deleted[0].before_ref and "P1-U-002 / P1-L-002" in deleted[0].before_ref
    e = pick(fx, fx.U[:1] + fx.L[:1])  # 아무것도 안 바뀜
    assert [r["run_no"] for r in e["runs"]] == [1]
    e = pick(fx, fx.U[:1] + fx.L[:1] + fx.U[2:])  # U3 넣기: No.1 유지, 새 행 번호는 3(지운 2를 다시 쓰지 않음)
    assert [r["run_no"] for r in e["runs"]] == [1, 3]


def test_remove_all_then_new_rows_do_not_reuse_numbers_and_empty_rows_survive(fx):
    from apps.catalog.models import ExecutionRecord

    e = pick(fx, fx.U[:2])
    ExecutionRecord.objects.create(experiment_id=fx.eid, executed_date="2026-04-01", run_no=9, created_by_id=fx.world.writer.id)
    e = pick(fx, [])
    assert [r["run_no"] for r in e["runs"]] == [9]  # 처음부터 비어 있던 행은 그대로
    e = pick(fx, fx.U[:1])
    assert [r["run_no"] for r in e["runs"]] == [9]  # 빈 행을 채운다
    assert e["runs"][0]["formulations"]["s1"]["code"] == "P1-U-001"


def test_same_set_is_noop_and_duplicates_collapse(fx):
    e = pick(fx, fx.U[:2])
    n = len(audit(fx.eid, "experiment.formulation_linked"))
    e2 = pick(fx, fx.U[:2] + fx.U[:1])
    assert e2["row_version"] == e["row_version"] and len(audit(fx.eid, "experiment.formulation_linked")) == n


def test_order_follows_table_order_and_latest_version_is_pinned(fx):
    from apps.catalog import services as cat

    cat.create_formulation_version(actor_for(fx.world.writer), fx.U[0], {"registration_status": "REFERENCE_ONLY"}, meta())
    e = pick(fx, [fx.L[0], fx.U[1], fx.U[0]])  # 요청 순서와 무관하게 상도 -> 하도, 배합표 안 순서
    assert [s["name"] for s in e["slots"]] == ["상도", "하도"]
    assert [r["formulations"][e["slots"][0]["id"]]["code"] for r in e["runs"]] == ["P1-U-001", "P1-U-002"]
    assert e["runs"][0]["formulations"]["s1"]["version_no"] == 2


def test_seventh_slot_rolls_everything_back(fx, world):
    from apps.catalog.models import Experiment
    from apps.core.errors import ValidationFailedError

    e = pick(fx, fx.U[:1])
    Experiment.objects.filter(id=fx.eid).update(slots=[*e["slots"], *({"id": f"x{i}", "name": f"k{i}"} for i in range(5))])
    extra = fid(issue(world, new_table(world, "새", "새", "N")["id"]))
    from apps.catalog import services as cat

    cat.create_formulation_version(actor_for(world.writer), extra, {"registration_status": "REFERENCE_ONLY"}, meta())
    before = view(world.writer, fx.eid)
    with pytest.raises(ValidationFailedError) as err:
        pick(fx, [extra])  # U1을 빼고 일곱째 칸을 만들게 하는 요청
    assert err.value.fields == {"slots": "배합 칸은 6개까지예요. 안 쓰는 칸을 지운 뒤 다시 고르세요."}
    assert view(world.writer, fx.eid) == before


def test_invalid_ids(fx, world):
    from apps.catalog import services as cat
    from apps.core.errors import NotFoundError, ValidationFailedError
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    other = create_project(actor_for(world.admin), ProjectInput("P2", "다른"), meta())
    foreign = fid(issue(world, new_table(world, "x", "x", "X")["id"]))  # 같은 프로젝트의 값 없는 배합
    with pytest.raises(ValidationFailedError) as err:
        pick(fx, [foreign])
    assert err.value.fields["formulation_ids"].startswith("값이 없는 배합이에요(번호만 있음): ")
    from apps.catalog.models import Formulation, FormulationTable

    t = FormulationTable.objects.create(project_id=other, name="o", table_role="o", table_code="O", table_position=1)
    f = Formulation.objects.create(table=t, code="P2-O-001", code_key="P2-O-001", seq=1)
    with pytest.raises(ValidationFailedError) as err:
        pick(fx, [str(f.id)])
    assert err.value.fields == {"formulation_ids": "이 프로젝트 배합표의 배합만 넣을 수 있어요."}
    with pytest.raises(NotFoundError):
        pick(fx, ["00000000-0000-4000-8000-000000000001"])
    for bad in ("x", ["x"], None):
        with pytest.raises(ValidationFailedError) as err:
            ex().select_formulations(actor_for(world.writer), fx.eid, {"formulation_ids": bad}, 0, meta())
        assert err.value.fields == {"formulation_ids": "배합을 다시 고르세요."}
    with pytest.raises(ValidationFailedError) as err:
        pick(fx, [fx.U[0]] * 1 + [fid(issue(world, fx.up)) for _ in range(0)] + [f"00000000-0000-4000-8000-{i:012d}" for i in range(101)])
    assert err.value.fields == {"formulation_ids": "한 번에 100개까지 넣어요."}


def test_legacy_sample_row_blocks_removal_atomically(fx):
    from apps.catalog import services as cat
    from apps.core.errors import StateConflictError

    e = pick(fx, fx.U[:2])
    cat.register_sample(actor_for(fx.world.writer), {"experiment_id": str(fx.eid), "execution_id": e["runs"][1]["id"], "code": "S1"}, meta())
    before = view(fx.world.writer, fx.eid)
    with pytest.raises(StateConflictError):
        pick(fx, fx.U[:1])
    assert view(fx.world.writer, fx.eid) == before


def test_slot_links_survive_put_slots_and_copy_rules(fx, world):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    e = pick(fx, fx.U[:1])
    new = make(world.writer, world, copy_from=str(fx.eid))
    assert view(world.writer, new)["slots"][0]["table_id"] == fx.up  # 같은 프로젝트: 복사
    p2 = create_project(actor_for(world.admin), ProjectInput("P2", "다른"), meta())
    from apps.catalog import experiments

    other = experiments.register_experiment(actor_for(world.writer), {"project_id": str(p2), "copy_from": str(fx.eid)}, meta())
    s = view(world.writer, other)["slots"]
    assert s[0]["name"] == "상도" and s[0]["table_id"] is None  # 다른 프로젝트: 연결 없이 이름만
    assert e["slots"][0]["table_id"] == fx.up


def test_permissions_version_idempotency(fx, world, make_user):
    from apps.core.errors import IdempotencyMismatchError, NotFoundError, PermissionDeniedError, StateConflictError

    other = make_user("author2")
    with pytest.raises(NotFoundError):  # 남의 초안
        pick(fx, fx.U[:1], user=other)
    e0 = view(world.writer, fx.eid)
    with pytest.raises(StateConflictError):  # 틀린 버전
        ex().select_formulations(actor_for(world.writer), fx.eid, {"formulation_ids": fx.U[:1]}, 99, meta())
    assert view(world.writer, fx.eid) == e0
    key = "k" * 32
    e1 = pick(fx, fx.U[:2], key=key)
    again = ex().select_formulations(actor_for(world.writer), fx.eid, {"formulation_ids": fx.U[:2]}, e0["row_version"], meta(key))
    assert len(again["runs"]) == 2 and again["row_version"] == e1["row_version"]
    with pytest.raises(IdempotencyMismatchError):
        ex().select_formulations(actor_for(world.writer), fx.eid, {"formulation_ids": fx.U[:3]}, e0["row_version"], meta(key))
    ex().submit_experiment(actor_for(world.writer), fx.eid, e1["row_version"], meta())
    with pytest.raises(PermissionDeniedError):  # 제출된 남의 실험
        pick(fx, fx.U[:1], user=other)
    from apps.projects.models import Project

    Project.objects.filter(id=world.project).update(status="ARCHIVED")
    with pytest.raises(StateConflictError):
        pick(fx, fx.U[:1])


def test_http_route(fx):
    from tests.conftest import TEST_PASSWORD, Api

    a = Api()
    assert a.post("/api/v1/auth/login", {"login_name": "writer", "password": TEST_PASSWORD}).status_code == 200
    a.csrf = a.client.cookies["csrftoken"].value
    url = f"/api/v1/experiments/{fx.eid}/formulations"
    v = view(fx.world.writer, fx.eid)["row_version"]
    r = a.put(url, {"expected_row_version": v, "formulation_ids": fx.U[:2]}, key="http1")
    assert r.status_code == 200 and len(r.json()["data"]["runs"]) == 2 and r.json()["data"]["slots"][0]["table_id"] == fx.up
    assert a.put(url, {"formulation_ids": []}, key="http2").status_code == 400  # 버전 없음
    assert a.put(url, {"expected_row_version": v, "formulation_ids": "x"}, key="http3").status_code == 422
    assert a.put(url, {"expected_row_version": v, "formulation_ids": []}, key="http4").status_code == 409
