"""T17 — FR-022 / AT-065 (A-09): 첨부 추출 결과 확인 후 고른 부분만 본문에 넣는다."""
import datetime as dt
import io

import pytest

from tests import files
from tests.conftest import actor_for, meta
from tests.integration.test_submission import grant, world  # noqa: F401

pytestmark = pytest.mark.django_db


@pytest.fixture
def env(world):
    from apps.catalog.services import create_collection
    from apps.notes.contracts import DraftCreateInput
    from apps.notes.services import create_note

    coll = create_collection(actor_for(world.admin), {"scope": "PERSONAL", "name": "원본"}, meta())
    from apps.authorization.models import PermissionGrant

    for a in ("assets.upload", "assets.read"):
        PermissionGrant.objects.create(user=world.writer, action=a, scope_type="COLLECTION", scope_id=coll, ownership="ANY")
    note = create_note(actor_for(world.writer), DraftCreateInput(project_id=world.project, work_date=dt.date(2026, 10, 2)), meta())
    return type("E", (), {"world": world, "coll": coll, "note": note})


def attach(env, filename, data, attach_to_note=True):
    from apps.assets import services
    from apps.assets.contracts import UploadInput
    from apps.jobs.worker import run_until_idle
    from apps.notes.services import add_attachment

    a = actor_for(env.world.writer)
    uid = services.begin_upload(a, UploadInput(env.coll, filename, len(data), None), meta())
    services.write_upload_content(a, uid, io.BytesIO(data))
    services.complete_upload(a, uid, meta())
    run_until_idle()
    vid = services.upload_result(a, uid)["version_id"]
    if attach_to_note:
        add_attachment(a, env.note.note_id, {"asset_version_id": vid}, meta())
    return vid


def preview(env, vid, user=None):
    from apps.imports.extraction_insert import extraction_preview

    return extraction_preview(actor_for(user or env.world.writer), env.note.note_id, vid)


def insert(env, vid, ids, user=None, confirmed=True, version=None, key=None):
    from apps.imports.extraction_insert import insert_extraction
    from apps.notes.services import get_draft_view

    current = get_draft_view(actor_for(env.world.writer), env.note.note_id).draft_version
    data = {"asset_version_id": vid, "segment_ids": ids, "confirmed": confirmed,
            "expected_draft_version": current if version is None else version}
    return insert_extraction(actor_for(user or env.world.writer), env.note.note_id, data, meta(key))


def texts(view):
    from apps.notes.body import lines

    return lines(view.content["body_json"])


def test_txt_lines_have_locations_and_only_selected_lines_are_inserted(env):
    vid = attach(env, "측정.txt", "점도 1200 cP\n\n온도 25 ℃\n습도 40 %".encode())
    p = preview(env, vid)
    assert p["status"] == "SUCCEEDED"
    assert [(s["id"], s["locator"], s["text"]) for s in p["segments"]] == [
        ("l1", "1줄", "점도 1200 cP"), ("l3", "3줄", "온도 25 ℃"), ("l4", "4줄", "습도 40 %")]
    v = insert(env, vid, ["l4", "l1"])
    assert texts(v) == ["점도 1200 cP", "습도 40 %", "출처: 측정.txt v1 · 1줄, 4줄 (추출기 text-basic 1)"]


def test_csv_rows_become_a_table_with_row_locations(env):
    vid = attach(env, "결과.csv", "시료,점도\nS-1,1200\nS-2,1350\n".encode())
    p = preview(env, vid)
    assert p["kind"] == "TABLE" and p["segments"][1] == {"id": "r2", "locator": "2행", "text": "S-1 | 1200", "cells": ["S-1", "1200"]}
    v = insert(env, vid, ["r1", "r3"])
    assert texts(v)[:2] == ["| 시료 | 점도 |", "| S-2 | 1350 |"] and texts(v)[2].startswith("출처: 결과.csv v1 · 1행, 3행")


def test_docx_paragraph_and_pdf_page_locations(env):
    d = attach(env, "보고.docx", files.docx(["첫 문단", "둘째 문단"]))
    assert [s["locator"] for s in preview(env, d)["segments"]] == ["문단 1", "문단 2"]
    p = attach(env, "분석.pdf", files.pdf("Viscosity 1200"))
    seg = preview(env, p)["segments"]
    assert seg[0]["id"] == "p1-l1" and seg[0]["locator"] == "1쪽 1줄" and "Viscosity 1200" in seg[0]["text"]


def test_unsupported_and_failed_extractions_show_no_success_and_cannot_insert(env):
    from apps.core.errors import DomainError

    png = attach(env, "사진.png", files.PNG)
    assert preview(env, png) == {"status": "UNSUPPORTED", "kind": None, "segments": [],
                                 "asset_version_id": png, "filename": "사진.png", "version_no": 1}
    broken = attach(env, "깨짐.pdf", b"%PDF-1.4\n%%EOF")
    assert preview(env, broken)["status"] == "FAILED"
    for vid in (png, broken):
        with pytest.raises(DomainError):
            insert(env, vid, ["l1"])


def test_requires_confirmation_attachment_and_known_segments(env):
    from apps.core.errors import ValidationFailedError

    vid = attach(env, "측정.txt", "a\nb".encode())
    with pytest.raises(ValidationFailedError):
        insert(env, vid, ["l1"], confirmed=False)
    with pytest.raises(ValidationFailedError):
        insert(env, vid, ["l9"])
    other = attach(env, "다른.txt", "x".encode(), attach_to_note=False)
    with pytest.raises(ValidationFailedError):
        preview(env, other)


def test_records_provenance_and_inserts_once_per_request_key(env):
    from apps.imports.models import ExtractionInsert

    vid = attach(env, "측정.txt", "a\nb".encode())
    from apps.notes.services import get_draft_view

    version = get_draft_view(actor_for(env.world.writer), env.note.note_id).draft_version
    insert(env, vid, ["l2"], key="same", version=version)
    insert(env, vid, ["l2"], key="same", version=version)  # 응답 유실 후 같은 요청 재시도
    rec = ExtractionInsert.objects.get(note_id=env.note.note_id)
    assert str(rec.asset_version_id) == vid and rec.segment_ids == ["l2"] and rec.extractor_version == "1"


def test_stale_draft_version_rejected(env):
    from apps.core.errors import DomainError

    vid = attach(env, "측정.txt", "a\nb".encode())
    with pytest.raises(DomainError) as e:
        insert(env, vid, ["l1"], version=99)
    assert e.value.status == 409


def test_reader_without_original_access_cannot_preview(env, make_user):
    from apps.core.errors import NotFoundError, PermissionDeniedError

    vid = attach(env, "측정.txt", "a".encode())
    outsider = make_user("outsider")
    grant(outsider, env.world.project, "notes.read", "notes.edit", "notes.draft.read")
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        preview(env, vid, user=outsider)
