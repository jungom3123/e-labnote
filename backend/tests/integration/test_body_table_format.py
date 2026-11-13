"""T37 — FR-010, FR-031 / AT-144~AT-146 (A-106, D-42): 표 칸 서식 속성 검사·발췌 사본 독립·병합 표의 글자 줄."""
import time

import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_comparisons import D, P, cmp, fx  # noqa: F401
from tests.integration.test_comparisons import exp as cmp_exp
from tests.integration.test_extraction_insert import attach as attach_txt
from tests.integration.test_extraction_insert import env  # noqa: F401
from tests.integration.test_extraction_insert import insert as extract_insert
from tests.security.test_import_visibility import insert as table_insert
from tests.security.test_import_visibility import ready  # noqa: F401
from tests.integration.test_reports import create, draft, excerpt, fresh, save
from tests.integration.test_submission import complete_draft, decide, open_review, submit, world  # noqa: F401
from tests.security.test_exports import create as export_create
from tests.security.test_exports import package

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
    {"colwidth": [120, 0], "align": "center"},
    {"align": None},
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
    {"bw": 9}, {"bw": 1}, {"bw": True}, {"bw": "2"}, {"bw": 2.5}, {"bw": 2.0}, {"bw": []}, {"bw": {}},
    {"bg": []}, {"bg": {}}, {"size": []}, {"bc": {}}, {"colwidth": 5}, {"colwidth": [1.5]}, {"colwidth": ["1"]}, {"colwidth": [-1]},
    {"colwidth": [True]}, {"colwidth": [0] * 101}, {"align": "justify"}, {"align": []}, {"align": 1},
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

    from apps.notes.models import NoteRevision

    hashes = [NoteRevision.objects.get(id=rev.id).snapshot_hash for _, rev, _ in snaps]  # 저장된 값(시험이 계산하지 않음)
    assert hashes[0] and hashes[1] and hashes[0] != hashes[1]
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
    assert L(doc([c(text="a", rowspan=2, colspan=2)], [c(text="b", colspan=2)])) == ["| a |  |", "|  |  | b |  |"]


def test_lines_rowspan_beyond_table_is_clamped():
    assert L(doc([c(text="a", rowspan=100), c(text="b")])) == ["| a | b |"]
    assert L(doc([c(text="a", rowspan=100), c(text="b")], [c(text="c")])) == ["| a | b |", "|  | c |"]


# ---- 병합으로 줄 너비가 부푸는 DoS 방어(리뷰 지적) ----
def _blowup(rows, cells):
    return doc(*[[c(text="x", colspan=100, rowspan=100) for _ in range(cells)] for _ in range(rows)])


@pytest.mark.parametrize("rows,cells", [(10, 10), (20, 10), (40, 10), (1, 2)])
def test_oversized_merge_grid_rejected_with_422_and_nothing_stored(world, rows, cells):
    from apps.core.errors import ValidationFailedError
    from apps.notes import services

    good = new_draft(world, doc([c(text="기존")]))
    with pytest.raises(ValidationFailedError) as e:
        services.save_draft(actor_for(world.writer), good.note_id, {"body_json": _blowup(rows, cells)}, good.etag, meta())
    assert "body_json" in e.value.fields
    assert services.get_draft_view(actor_for(world.writer), good.note_id).content["body_json"] == doc([c(text="기존")])


def test_width_limit_is_100_columns_including_carried_rowspans():
    from apps.core.errors import ValidationFailedError
    from apps.notes.body import validate

    validate(doc([c(text="x", colspan=100)]))
    validate(doc([c(text="x") for _ in range(100)]))
    with pytest.raises(ValidationFailedError):
        validate(doc([c(text="x") for _ in range(101)]))
    with pytest.raises(ValidationFailedError):  # 윗줄 rowspan이 99칸을 차지한 채 아래 줄이 2칸 더 놓인다
        validate(doc([c(text="x", colspan=99, rowspan=2)], [c(text="a"), c(text="b")]))


def test_lines_of_maximal_allowed_table_is_fast_and_bounded():
    from apps.notes.body import validate

    rows = [[c(text="x", colspan=1, rowspan=100) for _ in range(100)] if i % 100 == 0 else [] for i in range(250)]
    body = doc(*rows)
    validate(body)
    t0 = time.perf_counter()
    out = L(body)
    assert time.perf_counter() - t0 < 2
    assert len(out) == 250 and sum(map(len, out)) < 250 * 400
    # 옛 본문(검증 전)이 너비 초과여도 읽기는 잘라서 끝난다
    start = time.perf_counter()
    big = L(_blowup(40, 10))
    assert time.perf_counter() - start < 2 and max(map(len, big)) < 400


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


def test_formatted_table_survives_formulation_table_and_extraction_inserts(ready, env):  # noqa: F811
    from apps.notes.services import save_draft

    fmt = doc([c("tableHeader", "h", bg="blue", bw=3, bc="red", size="XL", colspan=1, rowspan=1)])
    w = actor_for(ready.world.writer)
    v = save_draft(w, ready.note.note_id, {"body_json": fmt}, ready.note.etag, meta())
    out = table_insert(ready, [ready.rows["F 1"]], [ready.col["LFP"]], version=v.draft_version)
    tables = [n for n in out.content["body_json"]["content"] if n["type"] == "table"]
    assert len(tables) == 2 and tables[0]["content"][0]["content"][0]["attrs"]["bg"] == "blue"

    vid = attach_txt(env, "측정.txt", "점도 1200 cP".encode())
    v = save_draft(actor_for(env.world.writer), env.note.note_id, {"body_json": fmt}, env.note.etag, meta())
    out = extract_insert(env, vid, ["l1"], version=v.draft_version)
    body = out.content["body_json"]
    assert body["content"][0]["content"][0]["content"][0]["attrs"]["bg"] == "blue"
    assert "점도 1200 cP" in L(body)


def test_merged_table_in_revision_diff_and_export_json_and_removed_value_not_searchable(world):
    import json

    from apps.jobs.worker import run_until_idle
    from apps.notes import diff, services
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records

    def merged(right):
        return doc([c("tableHeader", "머리1"), c("tableHeader", "머리2")], [c(text="합침값", rowspan=2, bg="red"), c(text=right)], [c(text="아래")])

    v = complete_draft(world, body_json=merged("오른쪽"))
    rev1 = submit(world, v)
    decide(world, open_review(rev1.id).id, rev1.id)
    w = actor_for(world.writer)
    d = services.start_amendment(w, v.note_id, rev1.id, meta(reason="정정"))
    d = services.save_draft(w, v.note_id, {"body_json": merged("바뀜")}, d.etag, meta())
    rev2 = submit(world, d)

    ops = diff.compare_revisions(w, rev1.id, rev2.id)["body"]
    assert ops == [{"op": "removed", "text": "| 합침값 | 오른쪽 |"}, {"op": "added", "text": "| 합침값 | 바뀜 |"}]

    job = export_create(world.writer, note_id=v.note_id, include_history=True)
    run_until_idle()
    z = package(world.writer, job.job_id)
    manifest = json.loads(z.read("manifest.json"))
    first = next(r for r in manifest["revisions"] if r["revision_no"] == 1)
    cell = json.loads(z.read(first["path"]))["snapshot"]["body_json"]["content"][0]["content"][1]["content"][0]
    assert cell["attrs"] == {"rowspan": 2, "bg": "red"}
    assert "| 합침값 | 오른쪽 |" in z.read(first["markdown_path"]).decode()

    # 병합으로 사라진(편집기가 지운) 값은 본문에 없으므로 검색되지 않는다
    assert search_records(w, SearchQuery(q="사라진값")).total == 0
    assert search_records(w, SearchQuery(q="아래")).total >= 1


# ---- 보안 검토 후속: 템플릿 본문 우회·증폭 상한·시작 번호 ----

EVIL = {"type": "doc", "content": [{"type": "table", "content": [{"type": "tableRow", "content": [
    {"type": "tableCell", "attrs": {"colspan": 10**9, "bg": "x\" onmouseover=alert(1) a=\"", "colwidth": ["1px;x:"], "onclick": "a"},
     "content": [{"type": "paragraph", "content": [t("hi")]}]}]}]}]}


def test_template_rejects_invalid_initial_body(make_user):
    from apps.core.errors import ValidationFailedError
    from apps.templates import services as tpl
    a = actor_for(make_user())
    tid = tpl.create_template(a, {"name": "x"}, meta())
    with pytest.raises(ValidationFailedError) as e:
        tpl.create_template_version(a, tid, {"field_schema": [], "initial_body": EVIL}, meta())
    assert "initial_body" in e.value.fields


def test_invalid_template_row_cannot_reach_note_or_revision(make_user):
    from apps.core.errors import ValidationFailedError
    from apps.notes import services
    from apps.notes.contracts import DraftCreateInput
    from apps.templates import services as tpl
    a = actor_for(make_user())
    tid = tpl.create_template(a, {"name": "x"}, meta())
    tv = tpl.create_template_version(a, tid, {"field_schema": [], "initial_body": {"type": "doc", "content": []}}, meta())
    from apps.templates.models import TemplateVersion
    TemplateVersion.objects.filter(id=tv.id).update(initial_body=EVIL)  # 검사를 거치지 않은 행
    with pytest.raises(ValidationFailedError):
        services.create_note(a, DraftCreateInput(template_version_id=tv.id), meta())


def test_table_children_must_be_rows_and_cells():
    from apps.core.errors import ValidationFailedError
    from apps.notes import body as B
    for bad in ({"type": "table", "content": [{"type": "doc"}]},
                {"type": "table", "content": [{"type": "tableRow", "content": [{"type": "paragraph"}]}]}):
        with pytest.raises(ValidationFailedError):
            B.validate({"type": "doc", "content": [bad]})


def test_table_cell_budget_worst_cases_and_legit_result_table():
    import json
    from apps.core.errors import ValidationFailedError
    from apps.notes import body as B
    row = lambda *cs: {"type": "tableRow", "content": list(cs)}  # noqa: E731
    big = {"type": "tableCell", "attrs": {"colspan": 100, "rowspan": 100}}
    rows = [row(big) if i % 100 == 0 else {"type": "tableRow"} for i in range(43000)]
    worst = {"type": "doc", "content": [{"type": "table", "content": rows}]}
    assert len(json.dumps(worst)) < 1_000_000
    start = time.perf_counter()
    with pytest.raises(ValidationFailedError):
        B.validate(worst)
    assert time.perf_counter() - start < 0.3
    legit = {"type": "doc", "content": [{"type": "table", "content": [
        row(*[{"type": "tableCell"} for _ in range(10)]) for _ in range(2000)]}]}
    assert B.validate(legit) is legit


def test_ordered_list_start_must_be_int():
    from apps.core.errors import ValidationFailedError
    from apps.notes import body as B
    mk = lambda s: {"type": "doc", "content": [{"type": "orderedList", "attrs": {"start": s}, "content": [  # noqa: E731
        {"type": "listItem", "content": [{"type": "paragraph"}]}]}]}
    for bad in ("x", True, 2.0, -1, 10**9):
        with pytest.raises(ValidationFailedError):
            B.validate(mk(bad))
    B.validate(mk(3))
    B.validate(mk(None))
