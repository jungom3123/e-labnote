"""T23 — FR-010 / AT-073 (A-19, D-16): 제목·목록·아래/위첨자·표 본문."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_submission import complete_draft, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db


def t(text, *marks):
    node = {"type": "text", "text": text}
    if marks:
        node["marks"] = [{"type": m} for m in marks]
    return node


def cell(kind, text):
    return {"type": kind, "content": [{"type": "paragraph", "content": [t(text)]}]}


RICH = {"type": "doc", "content": [
    {"type": "heading", "attrs": {"level": 2}, "content": [t("점도 측정")]},
    {"type": "paragraph", "content": [t("H"), t("2", "subscript"), t("O 사용, 10"), t("3", "superscript")]},
    {"type": "bulletList", "content": [{"type": "listItem", "content": [{"type": "paragraph", "content": [t("LFP 건조")]}]}]},
    {"type": "orderedList", "attrs": {"start": 1}, "content": [{"type": "listItem", "content": [{"type": "paragraph", "content": [t("교반")]}]}]},
    {"type": "table", "content": [
        {"type": "tableRow", "content": [cell("tableHeader", "구분"), cell("tableHeader", "NMP")]},
        {"type": "tableRow", "content": [cell("tableCell", "F 1"), cell("tableCell", "3.804")]},
    ]},
]}


def test_legacy_paragraph_blocks_convert_to_doc():
    from apps.notes.body import lines, to_doc

    doc = to_doc({"blocks": [{"type": "paragraph", "text": "첫 줄"}, {"type": "paragraph", "text": ""}]})
    assert doc["type"] == "doc" and lines(doc) == ["첫 줄", ""]
    assert lines({"blocks": [{"type": "paragraph", "text": "옛 스냅샷"}]}) == ["옛 스냅샷"]
    assert to_doc({}) == {"type": "doc", "content": []}


def test_lines_flatten_headings_lists_scripts_and_tables():
    from apps.notes.body import lines

    assert lines(RICH) == ["## 점도 측정", "H₂O 사용, 10³", "- LFP 건조", "1. 교반", "| 구분 | NMP |", "| F 1 | 3.804 |"]


@pytest.mark.parametrize("bad", [
    {"type": "doc", "content": [{"type": "image", "attrs": {"src": "x"}}]},
    {"type": "doc", "content": [{"type": "paragraph", "content": [t("x", "link")]}]},
    {"type": "doc", "content": [{"type": "heading", "attrs": {"level": 9}, "content": [t("x")]}]},
    {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": 3}]}]},
    {"type": "doc", "content": "not-a-list"},
    ["not", "a", "doc"],
])
def test_unsupported_nodes_are_rejected(world, bad):
    from apps.core.errors import ValidationFailedError
    from apps.notes.contracts import DraftCreateInput
    from apps.notes.services import create_note, save_draft

    w = actor_for(world.writer)
    v = create_note(w, DraftCreateInput(project_id=world.project), meta())
    with pytest.raises(ValidationFailedError):
        save_draft(w, v.note_id, {"body_json": bad}, v.etag, meta())


def test_rich_body_round_trips_and_reaches_diff_search_export(world):
    from apps.exports.packager import _markdown
    from apps.notes.models import NoteRevision
    from apps.notes.diff import compare_revisions
    from apps.notes.services import get_draft_view, get_revision, save_draft, start_amendment
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records
    from tests.integration.test_submission import decide, open_review

    v = complete_draft(world, body_json={"blocks": [{"type": "paragraph", "text": "이전 본문"}]})
    first = submit(world, v)
    decide(world, open_review(first.id).id, first.id)
    w = actor_for(world.writer)
    d = start_amendment(w, v.note_id, first.id, meta(reason="표 추가"))
    d = save_draft(w, v.note_id, {"body_json": RICH}, d.etag, meta())
    assert get_draft_view(w, v.note_id).content["body_json"] == RICH
    assert d.content["body_schema_version"] == 2
    second = submit(world, d)

    snap = get_revision(w, v.note_id, second.id)
    assert snap["snapshot"]["body_json"] == RICH
    body = compare_revisions(w, first.id, second.id)["body"]
    assert {"op": "removed", "text": "이전 본문"} in body and {"op": "added", "text": "| F 1 | 3.804 |"} in body
    assert search_records(w, SearchQuery(q="3.804")).total >= 1
    assert "| F 1 | 3.804 |" in _markdown(NoteRevision.objects.get(id=second.id), snap["snapshot"], [])
