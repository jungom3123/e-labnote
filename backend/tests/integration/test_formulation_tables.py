"""T29 — FR-021, FR-029, FR-009 / AT-100, AT-101, AT-102: 배합표 여러 개·원료 열·빈 행 저장·복사."""
import pytest
from django.db import connection

from tests.conftest import actor_for, meta
from tests.integration.test_formulation_numbers import setup_format
from tests.integration.test_formulation_table import HEADER, ROWS
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def t():
    from apps.imports import table

    return table


def new_table(world, name="하도", role="하도", user=None):
    return t().create_table(actor_for(user or world.writer), world.project, {"name": name, "role": role}, meta())


def default_id(world):
    return t().default_table(actor_for(world.writer), world.project)


def material(world, code="AC-100", name="아크릴 수지", aliases=("acrylic",)):
    from apps.catalog import services as cat

    coll = cat.create_collection(actor_for(world.writer), {"scope": "PERSONAL", "name": f"{code} 자료"}, meta())
    mid = cat.register_material(actor_for(world.writer), {"collection_id": coll, "code": code, "name": name, "aliases": list(aliases)}, meta())
    return mid


def issue(world, tid, **data):
    return t().issue_formulation(actor_for(world.writer), tid, data, meta())


# ---- AT-100 ----

def test_tables_are_ordered_and_numbers_continue_across_tables(world):
    tid1 = default_id(world)
    assert [issue(world, tid1)["code"], issue(world, tid1)["code"]] == ["P-1-001", "P-1-002"]
    two = new_table(world)
    assert two["position"] == 2 and two["role"] == "하도" and two["unit"] == ""
    assert [x["position"] for x in t().list_tables(actor_for(world.writer), world.project)] == [1, 2]
    assert issue(world, two["id"])["code"] == "P-1-003"  # 번호는 프로젝트 범위
    assert [r["code"] for r in t().get_table(actor_for(world.writer), two["id"])["rows"]] == ["P-1-003"]
    # 기본 표(별칭)는 position 1 표
    assert [r["code"] for r in t().get_table(actor_for(world.writer), world.project)["rows"]] == ["P-1-001", "P-1-002"]


def test_paste_into_second_table_rejects_codes_of_first_table(world):
    setup_format(world, "F")
    tid1 = default_id(world)
    issue(world, tid1, serial=1)
    two = new_table(world)["id"]
    text = "\n".join([HEADER, ROWS[0].replace("F 1", "F1"), ROWS[1]])
    prev = t().preview_paste(actor_for(world.writer), two, {"text": text})
    assert [bool(r["error"]) for r in prev["rows"]] == [True, False]
    with pytest.raises(Exception):
        t().commit_paste(actor_for(world.writer), two, {"text": text, "unit": "g"}, meta())
    assert t().commit_paste(actor_for(world.writer), two, {"text": text, "unit": "g", "skip_error_rows": True}, meta())["created"] == 1
    assert issue(world, tid1)["code"] == "F3"  # 마지막 행(F2) 다음, 두 번째 표 행도 프로젝트 범위 순서


def test_default_table_survives_0005_defaults_and_format_f_continues(world):
    from apps.catalog.models import Collection

    setup_format(world, "F")
    tid = default_id(world)
    c = Collection.objects.get(id=tid)
    assert (c.table_position, c.table_role) == (1, "")
    issue(world, tid, serial=5)
    assert issue(world, tid)["code"] == "F6"


def test_table_create_validation_and_inactive_project(world):
    from apps.core.errors import StateConflictError, ValidationFailedError
    from apps.projects.models import Project

    for bad in ({"name": ""}, {"name": "x" * 201}, {"name": "a", "role": "r" * 51}):
        with pytest.raises(ValidationFailedError):
            t().create_table(actor_for(world.writer), world.project, bad, meta())
    Project.objects.filter(id=world.project).update(status="CLOSED")
    with pytest.raises(StateConflictError):
        new_table(world)


def test_register_formulation_enforces_project_wide_number_uniqueness(world):
    from apps.catalog import services as cat
    from apps.core.errors import ValidationFailedError

    tid = default_id(world)
    two = new_table(world)["id"]
    w = actor_for(world.writer)
    cat.register_formulation(w, {"collection_id": str(tid), "code": "X-1", "name": "a"}, meta())
    with pytest.raises(ValidationFailedError):
        cat.register_formulation(w, {"collection_id": str(two), "code": "X -1", "name": "b"}, meta())


@pytest.mark.skipif("connection.vendor != 'postgresql'", reason="실제 병렬 트랜잭션은 PostgreSQL에서만 의미 있다(ELN_TEST_PG=1)")
@pytest.mark.django_db(transaction=True)
def test_parallel_issue_in_two_tables_never_duplicates(world):
    import threading


    tid = default_id(world)
    two = new_table(world)["id"]
    codes, errors = [], []

    def run(target):
        try:
            for _ in range(3):
                codes.append(issue(world, target)["code"])
        except Exception as e:  # noqa: BLE001
            errors.append(e)
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(x,)) for x in (tid, two)]
    [th.start() for th in threads]
    [th.join() for th in threads]
    assert not errors and len(set(codes)) == 6


# ---- AT-101 ----

def test_material_search_matches_name_code_alias_and_spaces(world):
    from apps.catalog import services as cat

    mid = material(world)
    material(world, code="XX-1", name="다른 원료", aliases=())
    for q in ("아크", "ACRYLIC", "acrylic", "아 크 릴", "ac-100"):
        assert [m["id"] for m in cat.list_materials(actor_for(world.reviewer), None, q)] == [str(mid)], q
    assert len(cat.list_materials(actor_for(world.reviewer), None, None)) == 2
    assert len(cat.list_materials(actor_for(world.reviewer), None, None)) <= 50
    assert cat.list_materials(actor_for(world.reviewer), None, "아크")[0]["collection_id"]


def test_material_search_is_capped_at_20(world):
    from apps.catalog import services as cat

    coll = cat.create_collection(actor_for(world.writer), {"scope": "PERSONAL", "name": "많은"}, meta())
    for i in range(25):
        cat.register_material(actor_for(world.writer), {"collection_id": coll, "code": f"R-{i:02}", "name": f"수지 {i}"}, meta())
    assert len(cat.list_materials(actor_for(world.writer), None, "수지")) == 20
    assert len(cat.list_materials(actor_for(world.writer), coll)) == 25  # 기존 호출은 그대로


def test_material_column_fills_component_material_and_name_is_snapshot(world):
    from apps.catalog.models import FormulationComponent, Material
    from apps.core.errors import NotFoundError, ValidationFailedError

    mid = material(world)
    tid = default_id(world)
    w = actor_for(world.writer)
    col = t().add_column(w, tid, {"material_id": str(mid)}, meta())
    assert (col["kind"], col["name"], col["material_id"]) == ("NUMBER", "아크릴 수지", str(mid))
    with pytest.raises(ValidationFailedError):
        t().add_column(w, tid, {"material_id": str(mid)}, meta())  # 같은 원료 두 번
    with pytest.raises(ValidationFailedError):
        t().add_column(w, tid, {"material_id": str(mid), "name": "x"}, meta())
    with pytest.raises(NotFoundError):
        t().add_column(w, tid, {"material_id": "00000000-0000-0000-0000-000000000001"}, meta())
    text_col = t().add_column(w, tid, {"name": "첨가제 종류", "kind": "TEXT"}, meta())
    t().set_unit(w, tid, {"unit": "g"}, meta())
    r = issue(world, tid, cells={col["id"]: "16.449", text_col["id"]: "5% HNBR"})
    comps = FormulationComponent.objects.filter(formulation_version_id=r["version_id"])
    assert [(c.material_id, c.amount_text) for c in comps] == [(mid, "16.449")]  # 이름 열은 구성 행이 아님
    Material.objects.filter(id=mid).update(name="바뀐 이름")
    cols = t().get_table(w, tid)["columns"]
    assert cols[0]["name"] == "아크릴 수지" and cols[0]["material_id"] == str(mid) and cols[1]["material_id"] is None


def test_manual_save_on_material_column_keeps_material_link(world):
    from apps.catalog.models import FormulationComponent

    mid = material(world)
    tid, w = default_id(world), actor_for(world.writer)
    col = t().add_column(w, tid, {"material_id": str(mid)}, meta())
    t().set_unit(w, tid, {"unit": "%"}, meta())
    f = issue(world, tid)
    v = t().save_row(w, f["formulation_id"], {"cells": {col["id"]: "3"}, "expected_version_no": None}, meta())
    assert FormulationComponent.objects.get(formulation_version_id=v["version_id"]).material_id == mid


# ---- AT-102 ----

def test_blank_row_creates_number_and_version_atomically(world):
    from apps.catalog.models import Formulation
    from apps.core.errors import ValidationFailedError

    tid, w = default_id(world), actor_for(world.writer)
    a = t().add_column(w, tid, {"name": "NMP", "kind": "NUMBER"}, meta())
    with pytest.raises(ValidationFailedError) as e:  # 단위 없음
        issue(world, tid, cells={a["id"]: "1"})
    assert "unit" in e.value.fields
    t().set_unit(w, tid, {"unit": "g"}, meta())
    with pytest.raises(ValidationFailedError):
        issue(world, tid, cells={a["id"]: "많이"})
    with pytest.raises(ValidationFailedError):
        issue(world, tid, cells={"nope": "1"})
    assert Formulation.objects.count() == 0  # 원자성: 실패하면 번호도 생기지 않는다
    r = issue(world, tid, cells={a["id"]: "16.449"}, remark="건조 30분")
    assert (r["code"], r["version_no"]) == ("P-1-001", 1)
    row = t().get_table(w, tid)["rows"][0]
    assert row["cells"] == {a["id"]: "16.449"} and row["remark"] == "건조 30분" and row["owner_id"] == str(world.writer.id)


def test_copy_makes_new_number_and_version_one_and_leaves_source(world):
    from apps.catalog.models import FormulationVersion
    from apps.core.errors import ValidationFailedError

    tid, w = default_id(world), actor_for(world.writer)
    a = t().add_column(w, tid, {"name": "NMP", "kind": "NUMBER"}, meta())
    t().set_unit(w, tid, {"unit": "%"}, meta())
    src = issue(world, tid, cells={a["id"]: "3.804"}, remark="메모")
    t().save_row(w, src["formulation_id"], {"cells": {a["id"]: "4"}, "remark": "메모2", "expected_version_no": 1}, meta())
    bare = issue(world, tid)
    c = issue(world, tid, copy_from=src["formulation_id"])
    assert (c["code"], c["version_no"]) == ("P-1-003", 1) and c["formulation_id"] != src["formulation_id"]
    v = FormulationVersion.objects.get(id=c["version_id"])
    latest = FormulationVersion.objects.get(formulation_id=src["formulation_id"], version_no=2)
    assert v.frozen_metadata["cells"] == latest.frozen_metadata["cells"] == {a["id"]: "4"}
    assert (v.frozen_metadata["remark"], v.frozen_metadata["unit"]) == ("메모2", "%")
    assert v.frozen_metadata["source"] == {"copied_from": str(latest.id)}
    assert FormulationVersion.objects.filter(formulation_id=src["formulation_id"]).count() == 2
    other = new_table(world)["id"]
    for kw in ({"copy_from": bare["formulation_id"]}, {"copy_from": src["formulation_id"], "cells": {}}):
        with pytest.raises(ValidationFailedError):
            issue(world, tid, **kw)
    with pytest.raises(ValidationFailedError):
        issue(world, other, copy_from=src["formulation_id"])  # 다른 표


def test_issue_is_idempotent_and_audited(world):
    from apps.audit.models import AuditEvent
    from apps.core.errors import IdempotencyMismatchError

    tid, w = default_id(world), actor_for(world.writer)
    a = t().add_column(w, tid, {"name": "NMP", "kind": "NUMBER"}, meta())
    t().set_unit(w, tid, {"unit": "g"}, meta())
    src = issue(world, tid, cells={a["id"]: "1"})
    m = meta("same-key")
    r1 = t().issue_formulation(w, tid, {"copy_from": src["formulation_id"]}, m)
    r2 = t().issue_formulation(w, tid, {"copy_from": src["formulation_id"]}, m)
    assert r1 == r2 and issue(world, tid)["code"] == "P-1-003"
    with pytest.raises(IdempotencyMismatchError):
        t().issue_formulation(w, tid, {"cells": {a["id"]: "2"}}, m)
    issued = AuditEvent.objects.get(action="formulation.issued", after_ref=r1["code"])
    assert issued.before_ref == "P-1-001"
    assert AuditEvent.objects.filter(action="formulation_table.created").count() == 0
    new_table(world)
    assert AuditEvent.objects.filter(action="formulation_table.created").count() == 1
    assert AuditEvent.objects.filter(action="formulation.version_created").count() == 2
