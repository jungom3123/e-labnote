"""T16 — FR-021 / AT-071, AT-072, AT-079 (A-18, A-23~A-25, D-17, D-22): 배합표 붙여넣기 이관과 입력 폼."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_formulation_numbers import setup_format
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db

HEADER = "구분\tNMP\tLFP\t전도성 카본\t5% PVdF\t5% PVA\t첨가제 양\t첨가제 종류\t분산제 양\t분산제 종류\t일시"
ROWS = [
    "F 1\t3.804\t16.449\t0.153\t8.892\t\t0.684\t5% HNBR\t0.0180\tMPC-800\t-",
    "F 2\t3.804\t16.449\t0.153\t8.892\t\t0.684\t5% HNBR\t0.0180\tDispers 655\t2026-03-19",
    "F 5\t3.804\t16.449 (건조 30분)\t0.153\t8.892\t\t0.684\t5% HNBR\t0.0180\tMPC-800\t2026-03-20",
    "F 9\t3.600\t16.578 (건조 30분)\t0.155\t8.961\t\t0.689\t5% HNBR\t0.0180\tMPC-800\t2026-03-20",
]
SAMPLE = "\n".join([HEADER, *ROWS])


def by_name(preview):
    return {c["name"]: c for c in preview["columns"]}


def cells(preview, row_index):
    names = {c["id"]: c["name"] for c in preview["columns"]}
    return {names[k]: v for k, v in preview["rows"][row_index]["cells"].items()}


def test_parse_detects_number_column_kinds_values_and_remarks():
    from apps.imports.table import parse_table

    p = parse_table(SAMPLE, "F", "P-1")
    assert p["number_column"] == 0 and [r["code"] for r in p["rows"]] == ["F 1", "F 2", "F 5", "F 9"]
    cols = by_name(p)
    assert "구분" not in cols
    assert {n: c["kind"] for n, c in cols.items()} == {
        "NMP": "NUMBER", "LFP": "NUMBER", "전도성 카본": "NUMBER", "5% PVdF": "NUMBER", "5% PVA": "NUMBER",
        "첨가제 양": "NUMBER", "첨가제 종류": "TEXT", "분산제 양": "NUMBER", "분산제 종류": "TEXT", "일시": "TEXT",
    }
    first, fifth, ninth = cells(p, 0), cells(p, 2), cells(p, 3)
    assert first["5% PVA"] == "0" and first["일시"] == "-" and first["첨가제 종류"] == "5% HNBR"
    assert first["분산제 양"] == "0.0180" and ninth["NMP"] == "3.600"  # 표시 정밀도 보존
    assert fifth["LFP"] == "16.449" and p["rows"][2]["remark"] == "LFP: 건조 30분"
    assert p["rows"][0]["remark"] == ""


def test_column_order_does_not_matter():
    from apps.imports.table import parse_table

    moved = "\n".join("\t".join([line.split("\t")[-1], *line.split("\t")[:-1]]) for line in SAMPLE.split("\n"))
    a, b = parse_table(SAMPLE, "F", "P-1"), parse_table(moved, "F", "P-1")
    assert b["number_column"] == 1
    assert [cells(a, i) for i in range(4)] == [cells(b, i) for i in range(4)]


def test_dash_and_blank_are_zero_only_in_number_columns():
    from apps.imports.table import parse_table

    # `-`·빈 칸만 있는 열은 숫자 열(예: 5% PVA)이라 0, 글자가 하나라도 있는 열은 그대로 둔다
    p = parse_table("구분\t양\t메모\t빈 열\nF1\t-\t-\t\nF2\t\t건조\t-", "F", "P-1")
    assert cells(p, 0) == {"양": "0", "메모": "-", "빈 열": "0"} and cells(p, 1) == {"양": "0", "메모": "건조", "빈 열": "0"}


def test_duplicate_and_blank_codes_are_error_rows():
    from apps.imports.table import parse_table

    p = parse_table("구분\t양\nF 1\t1\nF1\t2\n\t3", "F", "P-1")
    assert [bool(r["error"]) for r in p["rows"]] == [False, True, True]


def test_duplicate_header_names_get_distinct_column_ids():
    from apps.imports.table import parse_table

    p = parse_table("구분\t양\t양\nF1\t1\t2", "F", "P-1")
    assert len({c["id"] for c in p["columns"]}) == 2


# ---- 등록 ----

def commit(world, text=SAMPLE, user=None, **extra):
    from apps.imports.table import commit_paste

    return commit_paste(actor_for(user or world.writer), world.project, {"text": text, "unit": "g", **extra}, meta())


def table(world, user=None):
    from apps.imports.table import get_table

    return get_table(actor_for(user or world.writer), world.project)


def test_commit_registers_rows_atomically_with_unit_and_source(world):
    from apps.imports.models import TablePaste

    setup_format(world, "F")
    r = commit(world)
    assert r["created"] == 4
    t = table(world)
    assert t["unit"] == "g" and [row["code"] for row in t["rows"]] == ["F 1", "F 2", "F 5", "F 9"]
    names = {c["id"]: c["name"] for c in t["columns"]}
    row = t["rows"][2]
    assert {names[k]: v for k, v in row["cells"].items()}["LFP"] == "16.449" and row["remark"] == "LFP: 건조 30분"
    paste = TablePaste.objects.get(id=r["paste_id"])
    assert paste.raw_text == SAMPLE and paste.unit == "g"


def test_existing_numbers_block_commit_unless_skipped(world):
    from apps.core.errors import ValidationFailedError

    setup_format(world, "F")
    commit(world)
    again = "\n".join([HEADER, ROWS[0].replace("F 1", "F1"), ROWS[1].replace("F 2", "F 3")])
    with pytest.raises(ValidationFailedError):
        commit(world, again)
    assert len(table(world)["rows"]) == 4  # 아무것도 등록되지 않음
    r = commit(world, again, skip_error_rows=True)
    assert r["created"] == 1 and [s["code"] for s in r["skipped"]] == ["F1"]


def test_unit_must_be_percent_or_gram(world):
    from apps.core.errors import ValidationFailedError
    from tests.integration.test_formulation_numbers import own_default_table

    own_default_table(world)

    with pytest.raises(ValidationFailedError):
        commit(world, unit="kg")


def test_reviewer_cannot_paste(world):
    from apps.core.errors import PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        commit(world, user=world.reviewer)


# ---- 입력 폼 ----

def test_form_add_row_column_and_save_versions(world):
    from apps.imports.table import issue_formulation
    from apps.core.errors import StateConflictError
    from apps.imports.table import add_column, save_row, set_unit

    setup_format(world, "F")
    commit(world)
    w = actor_for(world.writer)
    new = issue_formulation(w, world.project, {}, meta())
    assert new["code"] == "F10"
    col = add_column(w, world.project, {"name": "용매 2", "kind": "NUMBER"}, meta())
    set_unit(w, world.project, {"unit": "%"}, meta())
    t = table(world)
    assert t["unit"] == "%" and t["columns"][-1]["name"] == "용매 2"
    nmp = next(c["id"] for c in t["columns"] if c["name"] == "NMP")
    v1 = save_row(w, new["id"], {"cells": {nmp: "3.9", col["id"]: ""}, "remark": "", "expected_version_no": None}, meta())
    assert v1["version_no"] == 1
    row = next(r for r in table(world)["rows"] if r["code"] == "F10")
    assert row["cells"][col["id"]] == "0" and row["unit"] == "%"
    v2 = save_row(w, new["id"], {"cells": {nmp: "4.0"}, "remark": "재측정", "expected_version_no": 1}, meta())
    assert v2["version_no"] == 2
    with pytest.raises(StateConflictError):
        save_row(w, new["id"], {"cells": {nmp: "4.1"}, "remark": "", "expected_version_no": 1}, meta())


def test_form_rejects_text_in_number_column(world):
    from apps.imports.table import issue_formulation
    from apps.core.errors import ValidationFailedError
    from apps.imports.table import add_column, save_row

    setup_format(world, "F")
    w = actor_for(world.writer)
    col = add_column(w, world.project, {"name": "NMP", "kind": "NUMBER"}, meta())
    f = issue_formulation(w, world.project, {}, meta())
    with pytest.raises(ValidationFailedError):
        save_row(w, f["id"], {"cells": {col["id"]: "많이"}, "remark": "", "expected_version_no": None}, meta())
