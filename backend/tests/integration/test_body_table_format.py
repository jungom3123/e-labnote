"""T37 — FR-010, FR-031 / AT-144~AT-146 (A-106, D-42): 표 칸 서식 속성 검사·발췌 사본 독립·병합 표의 글자 줄."""
import hashlib
import json

import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_comparisons import D, P, cmp, fx  # noqa: F401
from tests.integration.test_comparisons import exp as cmp_exp
from tests.integration.test_reports import create, draft, excerpt, fresh, save
from tests.integration.test_submission import complete_draft, decide, open_review, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db


def t(text):
    return {"type": "text", "text": text}


def c(kind="tableCell", text="x", **attrs):
    node = {"type": kind, "content": [{"type": "paragraph", "content": [t(text)]}]}
    if attrs:
        node["attrs"] = attrs
    return node


def doc(*rows):
    return {"type": "doc", "content": [{"type": "table", "content": [{"type": "tableRow", "content": list(r)} for r in rows]}]}


def new_draft(world, body):
    from apps.notes import services
    from apps.notes.contracts import DraftCreateInput

    w = actor_for(world.writer)
    v = services.create_note(w, DraftCreateInput(), meta())
    return services.save_draft(w, v.note_id, {"body_json": body}, v.etag, meta())


# ---- AT-144 ----
OK_ATTRS = [
    {"bg": "yellow", "size": "L", "bw": 2, "bc": "red"},
    {"bg": "gray", "size": "XL", "bw": 3, "bc": "black"},
    {"bg": None, "size": "S", "bw": None, "bc": None},
    {"colspan": 1, "rowspan": 1, "colwidth": None, "bg": "purple", "bc": "green"},
    {"colspan": 100, "rowspan": 100},
]


@pytest.mark.parametrize("attrs", OK_ATTRS)
@pytest.mark.parametrize("kind", ["tableCell", "tableHeader"])
def test_format_attrs_accepted_and_round_trip(world, attrs, kind):
    from apps.notes.services import get_draft_view

    body = doc([c(kind, "a", **attrs)])
    v = new_draft(world, body)
    assert get_draft_view(actor_for(world.writer), v.note_id).content["body_json"] == body


@pytest.mark.parametrize("attrs", [
    {"bg": "#ff0000"}, {"bg": "url(x)"}, {"bg": "pink"}, {"bg": 1}, {"bc": "pink"}, {"size": "40px"}, {"size": "M"},
    {"bw": 9}, {"bw": 1}, {"bw": True}, {"bw": "2"}, {"bw": 2.5},
    {"colspan": 0}, {"colspan": 101}, {"colspan": -1}, {"colspan": "2"}, {"colspan": True}, {"colspan": 1.5},
    {"rowspan": 0}, {"rowspan": 101}, {"rowspan": "2"}, {"rowspan": True},
    {"style": "color:red"}, {"color": "red"},
])
def test_bad_cell_attrs_rejected_and_draft_unchanged(world, attrs):
    from apps.core.errors import ValidationFailedError
    from apps.notes import services

    good = new_draft(world, doc([c(text="기존")]))
    with pytest.raises(ValidationFailedError) as e:
        services.save_draft(actor_for(world.writer), good.note_id, {"body_json": doc([c(**attrs)])}, good.etag, meta())
    assert "body_json" in e.value.fields
    assert services.get_draft_view(actor_for(world.writer), good.note_id).content["body_json"] == doc([c(text="기존")])


@pytest.mark.parametrize("node", [
    {"type": "paragraph", "attrs": {"bg": "yellow"}, "content": [t("x")]},
    {"type": "table", "attrs": {"bg": "yellow"}, "content": []},
    {"type": "table", "content": [{"type": "tableRow", "attrs": {"bg": "yellow"}, "content": []}]},
])
def test_format_attrs_only_on_cells(node):
    from apps.core.errors import ValidationFailedError
    from apps.notes.body import validate

    with pytest.raises(ValidationFailedError):
        validate({"type": "doc", "content": [node]})


def test_excerpt_works_when_body_already_has_formatted_table(world):
    from apps.catalog.models import Experiment
    from tests.integration.test_reports import exp

    eid = exp(world.writer, world.project)
    Experiment.objects.filter(id=eid).update(status="SUBMITTED")
    v = create(world.writer)
    v = save(world.writer, v, {"body_json": doc([c("tableHeader", "h", bg="blue", bw=3, bc="red", size="XL", colspan=1, rowspan=1)])})
    v = excerpt(world.writer, v, eid, ["purpose"])
    assert draft(world.writer, v)["body_json"]["content"][0]["content"][0]["content"][0]["attrs"]["bg"] == "blue"


# ---- AT-145 ----
def _state(world, eid):
    from apps.catalog.experiments import get_experiment
    from apps.catalog.models import MeasurementResult

    rows = list(MeasurementResult.objects.order_by("id").values_list("id", "value_text", "value_status", "unit"))
    return get_experiment(actor_for(world.writer), eid), rows


def test_formatted_excerpt_does_not_touch_experiment_data(fx):  # noqa: F811
    from tests.conftest import TEST_PASSWORD, Api

    w = fx.world
    eid, rid = cmp_exp(fx, "2026-04-01", ["P-1-U-001"], [(0, fx.visc, "10.7"), (1, fx.visc, "5")], runs=2)
    before_exp, before_rows = _state(w, eid)
    d = cmp().clean(D([fx.f["U1"]], [fx.visc]))
    before_pivot = P(fx, formulations=[fx.f["U1"]], items=[fx.visc])
    before_csv = cmp().to_csv(before_pivot)

    v = excerpt(w.writer, create(w.writer), eid, ["results"], run_ids=rid)
    body = draft(w.writer, v)["body_json"]
    table = next(b for b in body["content"] if b["type"] == "table")
    assert all("attrs" not in cell for row in table["content"] for cell in row["content"])  # 꾸밈 없는 표
    # 병합(아래 칸 값이 사라짐) + 배경색
    table["content"][1]["content"][1]["attrs"] = {"colspan": 1, "rowspan": 2, "colwidth": None, "bg": "yellow"}
    del table["content"][2]["content"][1]
    v = save(w.writer, fresh(w.writer, v), {"body_json": body})
    got = next(b for b in draft(w.writer, v)["body_json"]["content"] if b["type"] == "table")
    assert got["content"][1]["content"][1]["attrs"]["bg"] == "yellow"

    after_exp, after_rows = _state(w, eid)
    assert after_exp == before_exp and after_rows == before_rows
    assert "format" not in after_exp["result_table"]
    assert P(fx, formulations=[fx.f["U1"]], items=[fx.visc]) == before_pivot
    assert cmp().to_csv(cmp().pivot(actor_for(w.writer), d)) == before_csv

    a = Api()
    assert a.post("/api/v1/auth/login", {"login_name": "writer", "password": TEST_PASSWORD}).status_code == 200
    a.csrf = a.client.cookies["csrftoken"].value
    assert a.client.put(f"/api/v1/experiments/{eid}/result-format", data="{}", content_type="application/json", HTTP_X_CSRFTOKEN=a.csrf).status_code == 404

    # 같은 실험을 다시 발췌하면 꾸밈 없는 표
    v = excerpt(w.writer, fresh(w.writer, v), eid, ["results"], run_ids=rid)
    again = [b for b in draft(w.writer, v)["body_json"]["content"] if b["type"] == "table"][-1]
    assert all("attrs" not in cell for row in again["content"] for cell in row["content"])


def test_format_is_in_submitted_snapshot_and_fingerprint_and_revision_is_immutable(world):
    from apps.core.errors import DomainError
    from apps.notes import services
    from apps.notes.services import get_revision

    plain, fmt = doc([c(text="1")]), doc([c(text="1", bg="red", bw=2)])
    snaps = []
    for body in (plain, fmt):
        v = complete_draft(world, body_json=body)
        rev = submit(world, v)
        snaps.append((v, rev, get_revision(actor_for(world.writer), v.note_id, rev.id)["snapshot"]))
    assert snaps[0][2]["body_json"] == plain and snaps[1][2]["body_json"] == fmt

    def digest(s):
        return hashlib.sha256(json.dumps(s, sort_keys=True, ensure_ascii=False).encode()).hexdigest()

    assert digest(snaps[0][2]["body_json"]) != digest(snaps[1][2]["body_json"])
    v, rev, _ = snaps[1]
    with pytest.raises(DomainError):  # 제출된 뒤 초안 저장은 거부
        services.save_draft(actor_for(world.writer), v.note_id, {"body_json": plain}, v.etag, meta())
    decide(world, open_review(rev.id).id, rev.id)
    w = actor_for(world.writer)
    d = services.start_amendment(w, v.note_id, rev.id, meta(reason="서식 정정"))
    d = services.save_draft(w, v.note_id, {"body_json": plain}, d.etag, meta())
    new_rev = submit(world, d)
    assert new_rev.id != rev.id
    assert get_revision(w, v.note_id, rev.id)["snapshot"]["body_json"] == fmt


# ---- AT-146 ----
def L(body):
    from apps.notes.body import lines

    return lines(body)


def test_lines_plain_table_unchanged():
    assert L(doc([c("tableHeader", "a"), c("tableHeader", "b")], [c(text="1"), c(text="2")])) == ["| a | b |", "| 1 | 2 |"]
    assert L({"type": "doc", "content": [{"type": "table", "content": [{"type": "tableRow", "content": []}]}]}) == ["|  |"]


def test_lines_rowspan_pads_lower_row():
    body = doc([c("tableHeader", "a"), c("tableHeader", "b"), c("tableHeader", "c")],
               [c(text="1"), c(text="2", rowspan=2), c(text="3")],
               [c(text="4"), c(text="5")])
    assert L(body) == ["| a | b | c |", "| 1 | 2 | 3 |", "| 4 |  | 5 |"]


def test_lines_colspan_adds_blank_after_value():
    body = doc([c("tableHeader", "a", colspan=2), c("tableHeader", "b")], [c(text="1"), c(text="2"), c(text="3")])
    assert L(body) == ["| a |  | b |", "| 1 | 2 | 3 |"]


def test_lines_2x2_merge_and_format_not_emitted():
    body = doc([c(text="m", colspan=2, rowspan=2, bg="red", size="L", bw=3, bc="blue"), c(text="x")], [c(text="y")])
    out = L(body)
    assert out == ["| m |  | x |", "|  |  | y |"]


def test_lines_overlapping_merges_do_not_crash():
    assert L(doc([c(text="a", rowspan=2, colspan=2)], [c(text="b", colspan=2)]))


def test_merged_lines_reach_clipboard_markdown_diff_search(world):
    from apps.exports.packager import _markdown
    from apps.notes.clipboard import clipboard_content
    from apps.notes.models import NoteRevision
    from apps.notes.services import get_revision
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records

    w = actor_for(world.writer)
    body = doc([c("tableHeader", "머리1"), c("tableHeader", "머리2")],
               [c(text="합침값", rowspan=2, bg="red"), c(text="오른쪽")], [c(text="아래오른쪽")])
    v = complete_draft(world, body_json=body)
    rev = submit(world, v)
    snap = get_revision(w, v.note_id, rev.id)["snapshot"]
    md = _markdown(NoteRevision.objects.get(id=rev.id), snap, []).replace("\r\n", "\n")
    assert "| 합침값 | 오른쪽 |\n|  | 아래오른쪽 |" in md
    assert snap["body_json"]["content"][0]["content"][1]["content"][0]["attrs"] == {"rowspan": 2, "bg": "red"}
    out = clipboard_content(w, {"note_ids": [str(v.note_id)], "format": "TEXT"}, meta())
    assert "|  | 아래오른쪽 |" in out["items"][0]["lines"]
    assert search_records(w, SearchQuery(q="아래오른쪽")).total >= 1
