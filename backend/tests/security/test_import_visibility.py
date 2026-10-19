"""T16 — FR-021 / AT-057, AT-058, AT-061~AT-064: 배합표 행·열 선택을 노트 본문 표로 삽입."""
import datetime as dt

import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_formulation_numbers import setup_format
from tests.integration.test_formulation_table import SAMPLE
from tests.integration.test_submission import grant, world  # noqa: F401

pytestmark = pytest.mark.django_db


@pytest.fixture
def ready(world):
    from apps.imports.table import commit_paste, get_table
    from apps.notes.contracts import DraftCreateInput
    from apps.notes.services import create_note

    setup_format(world, "F")
    commit_paste(actor_for(world.writer), world.project, {"text": SAMPLE, "unit": "g"}, meta())
    t = get_table(actor_for(world.writer), world.project)
    view = create_note(actor_for(world.writer), DraftCreateInput(project_id=world.project, work_date=dt.date(2026, 10, 1)), meta())
    col = {c["name"]: c["id"] for c in t["columns"]}
    rows = {r["code"]: r["version_id"] for r in t["rows"]}
    return type("R", (), {"world": world, "note": view, "col": col, "rows": rows})


def insert(r, versions, columns, user=None, version=None, key=None, **extra):
    from apps.imports.insert import insert_table

    data = {"source_project_id": str(r.world.project), "version_ids": versions, "column_ids": columns,
            "expected_draft_version": r.note.draft_version if version is None else version, **extra}
    return insert_table(actor_for(user or r.world.writer), r.note.note_id, data, meta(key))


def body_table(view):
    return next(n for n in view.content["body_json"]["content"] if n["type"] == "table")


def rows_text(table):
    return [[c["content"][0].get("content", [{"text": ""}])[0]["text"] for c in row["content"]] for row in table["content"]]


def test_inserts_only_intersection_in_table_order(ready):
    v = insert(ready, [ready.rows["F 5"], ready.rows["F 1"]], [ready.col["LFP"], ready.col["NMP"]])
    assert rows_text(body_table(v)) == [["배합번호", "NMP (g)", "LFP (g)"], ["F 1", "3.804", "16.449"], ["F 5", "3.804", "16.449"]]


def test_remark_column_is_optional(ready):
    v = insert(ready, [ready.rows["F 5"]], [ready.col["NMP"]], include_remark=True)
    assert rows_text(body_table(v)) == [["배합번호", "NMP (g)", "비고"], ["F 5", "3.804", "LFP: 건조 30분"]]


def test_records_provenance(ready):
    from apps.imports.models import NoteTableInsert

    insert(ready, [ready.rows["F 1"]], [ready.col["NMP"]])
    rec = NoteTableInsert.objects.get(note_id=ready.note.note_id)
    assert rec.formulation_version_ids == [ready.rows["F 1"]] and rec.column_ids == [ready.col["NMP"]]
    assert rec.source_project_id == ready.world.project and rec.created_by_id == ready.world.writer.id


def test_stale_draft_version_is_rejected(ready):
    from apps.core.errors import DomainError

    insert(ready, [ready.rows["F 1"]], [ready.col["NMP"]])
    with pytest.raises(DomainError) as e:
        insert(ready, [ready.rows["F 2"]], [ready.col["NMP"]])  # 같은(이제 낡은) 초안 버전
    assert e.value.status == 409


def test_same_request_key_inserts_once(ready):
    from apps.notes.services import get_draft_view

    insert(ready, [ready.rows["F 1"]], [ready.col["NMP"]], key="k1")
    insert(ready, [ready.rows["F 1"]], [ready.col["NMP"]], key="k1")
    body = get_draft_view(actor_for(ready.world.writer), ready.note.note_id).content["body_json"]
    assert sum(1 for n in body["content"] if n["type"] == "table") == 1


def test_requires_edit_on_note_and_read_on_source(ready, make_user):
    from apps.core.errors import NotFoundError, PermissionDeniedError
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    with pytest.raises((PermissionDeniedError, NotFoundError)):
        insert(ready, [ready.rows["F 1"]], [ready.col["NMP"]], user=ready.world.reviewer)
    other = create_project(actor_for(ready.world.admin), ProjectInput("P-2", "다른"), meta())
    with pytest.raises(PermissionDeniedError):
        insert(ready, [ready.rows["F 1"]], [ready.col["NMP"]], source_project_id=str(other))


def test_versions_must_belong_to_source_table(ready):
    import uuid

    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError):
        insert(ready, [str(uuid.uuid4())], [ready.col["NMP"]])
    with pytest.raises(ValidationFailedError):
        insert(ready, [ready.rows["F 1"]], ["c-unknown"])


def test_inserted_table_is_a_fixed_copy(ready):
    from apps.imports.table import get_table, save_row
    from apps.notes.services import get_draft_view

    insert(ready, [ready.rows["F 1"]], [ready.col["NMP"]])
    w = actor_for(ready.world.writer)
    f1 = next(r for r in get_table(w, ready.world.project)["rows"] if r["code"] == "F 1")
    save_row(w, f1["formulation_id"], {"cells": {ready.col["NMP"]: "9.999"}, "remark": "", "expected_version_no": 1}, meta())
    body = get_draft_view(w, ready.note.note_id).content["body_json"]
    assert rows_text(next(n for n in body["content"] if n["type"] == "table"))[1] == ["F 1", "3.804"]
