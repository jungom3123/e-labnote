"""T29 — FR-021, FR-029, FR-009 / AT-100, AT-101, AT-102: 배합표 여러 개·원료 열·빈 행 저장·복사."""
import pytest
from django.db import connection

from tests.conftest import actor_for, meta
from tests.integration.test_formulation_numbers import own_default_table, setup_format
from tests.integration.test_formulation_table import HEADER, ROWS
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def t():
    from apps.imports import table

    return table


def new_table(world, name="하도", role="하도", code="L", user=None):
    return t().create_table(actor_for(user or world.writer), world.project, {"name": name, "role": role, "code": code}, meta())


def default_id(world):
    """옛 기본 표(코드 없음, 기존 번호 규칙)."""
    return own_default_table(world)


def material(world, code="AC-100", name="아크릴 수지", aliases=("acrylic",)):
    from apps.catalog import services as cat

    mid = cat.register_material(actor_for(world.writer), {"code": code, "name": name, "aliases": list(aliases)}, meta())
    return mid


def issue(world, tid, **data):
    return t().issue_formulation(actor_for(world.writer), tid, data, meta())


# ---- AT-100 ----

def test_tables_are_ordered_and_serial_is_per_table_code(world):
    tid1 = default_id(world)
    assert [issue(world, tid1)["code"], issue(world, tid1)["code"]] == ["P1-001", "P1-002"]  # 옛 기본 표 규칙
    lower, upper = new_table(world), new_table(world, "상도", "상도", "u")
    assert (lower["position"], lower["code"], lower["role"], lower["unit"]) == (2, "L", "하도", "")
    assert lower["owner"]["id"] == str(world.writer.id)
    assert [x["position"] for x in t().list_tables(actor_for(world.writer), world.project)] == [1, 2, 3]
    assert [issue(world, lower["id"])["code"] for _ in range(2)] == ["P1-L-001", "P1-L-002"]
    assert issue(world, upper["id"])["code"] == "P1-u-001"  # 표마다 001부터
    assert issue(world, upper["id"], serial=20)["code"] == "P1-u-020" and issue(world, upper["id"])["code"] == "P1-u-021"
    assert [r["code"] for r in t().get_table(actor_for(world.writer), lower["id"])["rows"]] == ["P1-L-001", "P1-L-002"]
    assert [r["code"] for r in t().get_table(actor_for(world.writer), world.project)["rows"]] == ["P1-001", "P1-002"]
    assert t().get_table(actor_for(world.writer), tid1)["code"] is None


def test_table_code_validation(world):
    from apps.core.errors import ValidationFailedError

    new_table(world, code="Ab")
    for bad in ("", "a-b", "a b", "x" * 11, "AB"):  # 하이픈·공백·길이·대소문자 무시 중복
        with pytest.raises(ValidationFailedError) as e:
            new_table(world, code=bad)
        assert "code" in e.value.fields, bad
    assert new_table(world, code=" 하도1 ")["code"] == "하도1"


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
    from apps.catalog.models import FormulationTable

    setup_format(world, "F")
    tid = default_id(world)
    c = FormulationTable.objects.get(id=tid)
    assert (c.table_position, c.table_role) == (1, "")
    issue(world, tid, serial=5)
    assert issue(world, tid)["code"] == "F6"


def test_table_create_validation_and_inactive_project(world):
    from apps.core.errors import StateConflictError, ValidationFailedError
    from apps.projects.models import Project

    for bad in ({"name": "", "code": "A"}, {"name": "x" * 201, "code": "A"}, {"name": "a", "role": "r" * 51, "code": "A"}):
        with pytest.raises(ValidationFailedError):
            t().create_table(actor_for(world.writer), world.project, bad, meta())
    Project.objects.filter(id=world.project).update(status="ARCHIVED")
    with pytest.raises(StateConflictError):
        new_table(world)


def test_no_generic_formulation_registration_and_old_library_formulations_are_read_only(world):
    """A-103: POST /formulations는 없고, 표가 없는 옛 배합은 목록으로만 보이며 새 버전을 만들 수 없다."""
    from apps.catalog import services as cat
    from apps.catalog.models import Formulation
    from apps.core.errors import StateConflictError

    assert not hasattr(cat, "register_formulation") and cat.list_formulations(actor_for(world.writer)) == []
    old = Formulation.objects.create(table=None, code="OLD-1", name="옛 배합")
    assert [f["code"] for f in cat.list_formulations(actor_for(world.reviewer))] == ["OLD-1"]
    with pytest.raises(StateConflictError):
        cat.create_formulation_version(actor_for(world.writer), old.id, {"registration_status": "REFERENCE_ONLY"}, meta())
    assert old.seq == 1 and Formulation.objects.create(table=None, code="OLD-2", name="x").seq == 2


def test_alias_without_any_table_asks_to_create_one_first(world):
    from apps.core.errors import StateConflictError

    with pytest.raises(StateConflictError):
        t().add_column(actor_for(world.writer), world.project, {"name": "x", "kind": "TEXT"}, meta())
    assert t().list_tables(actor_for(world.writer), world.project) == []


def test_next_number_skips_codes_already_taken_in_project(world):
    from apps.catalog.numbering import register_legacy_code
    from apps.catalog.models import FormulationTable

    tb = new_table(world, code="L")
    register_legacy_code(world.project, "P1-L-001", FormulationTable.objects.get(id=tb["id"]))
    own_default_table(world)
    # 다른 표에 이미 쓰인 L-002를 가진 경우: 새 표 L에서 001 다음이 막히지 않고 계속 올라간다
    register_legacy_code(world.project, "P1-L-002", FormulationTable.objects.filter(project=world.project).exclude(id=tb["id"]).first())
    assert issue(world, tb["id"])["code"] == "P1-L-003"


def test_table_code_charset_and_casefold(world):
    from apps.core.errors import ValidationFailedError

    assert new_table(world, code="Ab1가")["code"] == "Ab1가"
    for bad in ("é", "a_b", "一二", "ab1가".upper() + "가" * 7):
        with pytest.raises(ValidationFailedError):
            new_table(world, code=bad)
    with pytest.raises(ValidationFailedError):
        new_table(world, code="AB1가")


def test_list_tables_owner_lookup_is_batched(world, django_assert_max_num_queries):
    for c in "ABCDE":
        new_table(world, code=c)
    with django_assert_max_num_queries(12):
        out = t().list_tables(actor_for(world.writer), world.project)
    assert len(out) == 5 and all(x["owner"]["id"] == str(world.writer.id) for x in out)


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
        assert [m["id"] for m in cat.list_materials(actor_for(world.reviewer), q)] == [str(mid)], q
    assert len(cat.list_materials(actor_for(world.reviewer))) == 2
    assert cat.list_materials(actor_for(world.reviewer), "아크")[0].keys()


def test_material_search_is_capped_at_20(world):
    from apps.catalog import services as cat

    for i in range(25):
        cat.register_material(actor_for(world.writer), {"code": f"R-{i:02}", "name": f"수지 {i}"}, meta())
    assert len(cat.list_materials(actor_for(world.writer), "수지")) == 20
    assert len(cat.list_materials(actor_for(world.writer))) == 25  # 검색어 없이는 전체(A-103 이후 묶음 없음)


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
    assert (r["code"], r["version_no"]) == ("P1-001", 1)
    row = t().get_table(w, tid)["rows"][0]
    assert row["cells"] == {a["id"]: "16.449"} and row["remark"] == "건조 30분" and "owner_id" not in row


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
    assert (c["code"], c["version_no"]) == ("P1-003", 1) and c["formulation_id"] != src["formulation_id"]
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
    assert r1 == r2 and issue(world, tid)["code"] == "P1-003"
    with pytest.raises(IdempotencyMismatchError):
        t().issue_formulation(w, tid, {"cells": {a["id"]: "2"}}, m)
    issued = AuditEvent.objects.get(action="formulation.issued", after_ref=r1["code"])
    assert issued.before_ref == "P1-001"
    assert AuditEvent.objects.filter(action="formulation_table.created").count() == 1  # 자동으로 만든 기본 표
    new_table(world)
    assert AuditEvent.objects.filter(action="formulation_table.created").count() == 2
    assert AuditEvent.objects.filter(action="formulation.version_created").count() == 2


# ---- 표 수정·복사 ----

def test_update_table_name_role_only_and_no_code_change(world):
    from apps.core.errors import ValidationFailedError

    tb = new_table(world)
    w = actor_for(world.writer)
    out = t().update_table(w, tb["id"], {"name": "", "role": None}, meta())
    assert (out["name"], out["role"], out["code"]) == ("", "", "L")
    assert t().update_table(w, tb["id"], {"name": "새 이름", "role": "상도"}, meta())["role"] == "상도"
    with pytest.raises(ValidationFailedError) as e:
        t().update_table(w, tb["id"], {"code": "Z"}, meta())
    assert "code" in e.value.fields


def test_copy_table_copies_columns_and_latest_values_with_new_numbers(world):
    from apps.catalog.models import FormulationTable, FormulationComponent
    from apps.core.errors import ValidationFailedError

    w = actor_for(world.writer)
    mid = material(world)
    src = new_table(world, "원본", "상도", "S")["id"]
    col = t().add_column(w, src, {"material_id": str(mid)}, meta())
    t().set_unit(w, src, {"unit": "%"}, meta())
    r1 = issue(world, src, cells={col["id"]: "1"})
    issue(world, src)  # 번호만 있는 행
    t().save_row(w, r1["formulation_id"], {"cells": {col["id"]: "2"}, "remark": "r", "expected_version_no": 1}, meta())
    out = t().copy_table(w, src, {"name": "복사", "code": "C"}, meta())
    new = t().get_table(w, out["table_id"])
    assert (new["code"], new["unit"], new["columns"]) == ("C", "%", t().get_table(w, src)["columns"])
    assert [r["code"] for r in new["rows"]] == ["P1-C-001", "P1-C-002"]
    assert new["rows"][0]["cells"] == {col["id"]: "2"} and new["rows"][0]["remark"] == "r" and new["rows"][1]["version_no"] is None
    assert FormulationComponent.objects.get(formulation_version_id=new["rows"][0]["version_id"]).material_id == mid
    assert len(t().get_table(w, src)["rows"]) == 2 and FormulationTable.objects.get(id=out["table_id"]).table_position == 2
    with pytest.raises(ValidationFailedError):
        t().copy_table(w, src, {"name": "또", "code": "c"}, meta())  # 코드 중복(대소문자 무시)


# ---- AT-191 ----

def guide(world, target):
    r = t().get_table(actor_for(world.writer), target)
    return r["number_prefix"], r["next_serial"], r["serial_width"]


def test_number_guide_fields_and_one_request_serial_cells_remark(world):
    from apps.catalog.models import Formulation, FormulationVersion
    from apps.core.errors import ValidationFailedError

    w = actor_for(world.writer)
    assert guide(world, world.project) == ("", 1, 3)  # 표가 없는 프로젝트
    u = new_table(world, "상도", "상도", "U")
    assert guide(world, u["id"]) == ("P1-U-", 1, 3)
    issue(world, u["id"], serial=20)
    assert guide(world, u["id"]) == ("P1-U-", 21, 3)
    nxt = guide(world, u["id"])[1]
    assert issue(world, u["id"])["code"] == f"P1-U-{nxt:03d}"
    a = t().add_column(w, u["id"], {"name": "NMP", "kind": "NUMBER"}, meta())
    t().set_unit(w, u["id"], {"unit": "g"}, meta())
    r = issue(world, u["id"], serial=7, cells={a["id"]: "5"}, remark="메모")
    assert (r["code"], r["version_no"]) == ("P1-U-007", 1)
    row = next(x for x in t().get_table(w, u["id"])["rows"] if x["code"] == "P1-U-007")
    assert row["cells"] == {a["id"]: "5"} and row["remark"] == "메모"
    rows, versions = Formulation.objects.count(), FormulationVersion.objects.count()
    with pytest.raises(ValidationFailedError) as e:
        issue(world, u["id"], serial=7, cells={a["id"]: "6"})
    assert "serial" in e.value.fields
    assert (Formulation.objects.count(), FormulationVersion.objects.count()) == (rows, versions)


@pytest.mark.parametrize("fmt,prefix", [("F", "F"), ("HASH", "# ")])
def test_number_guide_prefix_for_legacy_formats(world, fmt, prefix):
    setup_format(world, fmt)
    assert guide(world, world.project)[0] == prefix
