"""T30 — FR-030, FR-032 / AT-105, O-36: 실험 초안은 작성자만, 제출 뒤 전원. 초안 첨부 원본도 같다."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_experiments import attach_file, ex, make
from tests.integration.test_submission import complete_draft, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _assets(settings, tmp_path):
    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None


@pytest.fixture
def cast(world, make_user):
    """writer가 만든 초안 + 그 밖의 사람들."""
    from apps.core.errors import NotFoundError  # noqa: F401

    eid = make(world.writer, world, work_date="2026-04-01")
    people = {"author": make_user("author2"), "approver": make_user("appr", approver=True), "manager": world.admin}
    return type("C", (), {"world": world, "eid": eid, "people": people})


def test_other_users_cannot_see_or_touch_a_draft(cast):
    from apps.core.errors import NotFoundError

    for who in cast.people.values():
        a = actor_for(who)
        assert ex().list_experiments(a, str(cast.world.project)) == [] and ex().list_experiments(a, q="T2604") == []
        calls = [
            lambda: ex().get_experiment(a, cast.eid),
            lambda: ex().update_experiment(a, cast.eid, {"title": "x"}, 0, meta()),
            lambda: ex().submit_experiment(a, cast.eid, 0, meta()),
            lambda: ex().put_slots(a, cast.eid, {"slots": [{"name": "x"}]}, 0, meta()),
            lambda: ex().link_formulations(a, cast.eid, {"slot_id": "s1", "text": "1"}, 0, meta()),
            lambda: ex().load_from(a, cast.eid, cast.eid, 0, meta()),
            lambda: ex().discard_experiment(a, cast.eid, {"reason": "x"}, meta()),
            lambda: ex().begin_attachment_upload(a, cast.eid, {"filename": "a.png", "byte_size": 5}, meta()),
        ]
        for call in calls:
            with pytest.raises(NotFoundError):
                call()
    # 원본으로 삼는 경로도 404: 불러오기·복사
    mine = make(cast.people["author"], cast.world)
    with pytest.raises(NotFoundError):
        ex().load_from(actor_for(cast.people["author"]), mine, cast.eid, 0, meta())
    with pytest.raises(NotFoundError):
        make(cast.people["author"], cast.world, copy_from=str(cast.eid))
    # 만든 사람은 모두 본다
    assert [e["id"] for e in ex().list_experiments(actor_for(cast.world.writer), mine=True)] == [str(cast.eid)]


def test_submitted_experiment_is_readable_by_all_but_writable_by_creator_only(cast):
    from apps.core.errors import PermissionDeniedError

    w = actor_for(cast.world.writer)
    ex().submit_experiment(w, cast.eid, 0, meta())
    for who in cast.people.values():
        a = actor_for(who)
        assert ex().get_experiment(a, cast.eid)["status"] == "SUBMITTED"
        assert [e["id"] for e in ex().list_experiments(a, str(cast.world.project))] == [str(cast.eid)]
        for call in (lambda: ex().update_experiment(a, cast.eid, {"title": "x"}, 1, meta()),
                     lambda: ex().put_slots(a, cast.eid, {"slots": [{"name": "x"}]}, 1, meta()),
                     lambda: ex().link_formulations(a, cast.eid, {"slot_id": "s1", "text": "1"}, 1, meta())):
            with pytest.raises(PermissionDeniedError):
                call()
    assert ex().update_experiment(w, cast.eid, {"title": "제출 뒤 수정"}, 1, meta()).version == 2


def test_inactive_creator_draft_stays_hidden_but_kept(cast):
    from apps.catalog.models import Experiment
    from apps.core.errors import NotFoundError

    cast.world.writer.is_active = False
    cast.world.writer.save()
    with pytest.raises(NotFoundError):
        ex().get_experiment(actor_for(cast.world.admin), cast.eid)
    assert Experiment.objects.filter(id=cast.eid).exists()


# ---- 초안 실험이 새지 않아야 하는 곳 ----

def test_draft_does_not_leak_to_samples_analytics_trace_and_notes(cast):
    from apps.analytics.services import aggregate_measurements, list_metrics
    from apps.catalog import services as cat
    from apps.core.errors import NotFoundError, ValidationFailedError

    w, other = actor_for(cast.world.writer), actor_for(cast.people["author"])
    coll = cat.create_collection(actor_for(cast.world.admin), {"scope": "PERSONAL", "name": "원료"}, meta())
    mat = cat.register_material(actor_for(cast.world.admin), {"collection_id": coll, "code": "M", "name": "m"}, meta())
    lot = cat.register_lot(actor_for(cast.world.admin), {"material_id": mat, "supplier_lot_code": "L1"}, meta())
    run = cat.record_execution(w, {"experiment_id": str(cast.eid), "executed_date": "2026-04-01",
                                   "materials": [{"material_lot_id": str(lot), "actual_value": "1", "unit": "g"}]}, meta())
    sample = cat.register_sample(w, {"experiment_id": str(cast.eid), "execution_id": str(run), "code": "S1"}, meta())
    from tests.conftest import ensure_item

    ensure_item(w, "점도", "cP")
    cat.record_measurement(w, {"sample_id": str(sample), "metric_name": "점도", "value": "5", "unit": "cP", "value_status": "MEASURED"}, meta())
    q = {"project_id": str(cast.world.project), "metric_name": "점도"}
    assert len(cat.list_samples(w, cast.eid)) == 1 and len(aggregate_measurements(w, q)["points"]) == 1
    assert len(cat.trace_lot(w, lot)["executions"]) == 1 and list_metrics(w, cast.world.project) == ["점도"]
    for who in (other, actor_for(cast.people["manager"])):
        with pytest.raises(NotFoundError):
            cat.list_samples(who, cast.eid)
        assert aggregate_measurements(who, q)["points"] == [] and list_metrics(who, cast.world.project) == []
        assert cat.trace_lot(who, lot)["executions"] == []
    for call in (lambda: cat.register_sample(other, {"experiment_id": str(cast.eid), "code": "S2"}, meta()),
                 lambda: cat.record_execution(other, {"experiment_id": str(cast.eid), "executed_date": "2026-04-01"}, meta()),
                 lambda: cat.record_measurement(other, {"sample_id": str(sample), "metric_name": "점도", "value": "1", "unit": "cP", "value_status": "MEASURED"}, meta())):
        with pytest.raises(NotFoundError):
            call()
    # 제출하면 모두에게 보인다
    ex().submit_experiment(w, cast.eid, 1, meta())
    assert len(aggregate_measurements(other, q)["points"]) == 1 and len(cat.trace_lot(other, lot)["executions"]) == 1
    assert len(cat.list_samples(other, cast.eid)) == 1


def test_note_link_and_submit_guards(cast, make_user):
    from apps.core.errors import ValidationFailedError
    from apps.notes import services as notes

    other = cast.people["author"]
    from tests.integration.test_submission import grant

    grant(other, cast.world.project, "notes.read", "notes.create", "notes.edit", "notes.submit", "notes.draft.read", "notes.amend")
    base = {"title": "t", "result_summary": "r", "result_status": "DONE", "primary_formulation_state": "NONE",
            "formulation_none_reason": "NON_EXPERIMENT", "primary_experiment_state": "LINKED", "experiment_none_reason": None}
    # 남의 초안 실험은 연결할 수 없다
    with pytest.raises(ValidationFailedError) as err:
        from apps.notes.contracts import DraftCreateInput
        import datetime as dt

        v = notes.create_note(actor_for(other), DraftCreateInput(project_id=cast.world.project, work_date=dt.date(2026, 10, 18)), meta())
        notes.save_draft(actor_for(other), v.note_id, {**base, "primary_experiment_id": str(cast.eid)}, v.etag, meta())
    assert "primary_experiment_id" in err.value.fields
    # 내 초안 실험은 연결되지만 노트 제출은 막힌다 -> 실험 제출 뒤 통과
    v = complete_draft(cast.world, primary_experiment_state="LINKED", primary_experiment_id=str(cast.eid), experiment_none_reason=None)
    with pytest.raises(ValidationFailedError) as err:
        submit(cast.world, v)
    assert "primary_experiment_state" in err.value.fields
    ex().submit_experiment(actor_for(cast.world.writer), cast.eid, 0, meta())
    assert submit(cast.world, v).version == 1


# ---- O-36: 초안 첨부 원본은 작성자만 ----

def test_draft_attachment_bytes_are_author_only_until_submit(cast):
    from apps.assets import services as assets
    from apps.assets.models import AssetVersion
    from apps.core.errors import NotFoundError
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records
    from apps.jobs.worker import run_until_idle

    w = actor_for(cast.world.writer)
    data = "초안첨부 전용 문구 청색".encode()
    vid = attach_file(cast.world.writer, cast.eid, "메모.txt", data)
    ex().add_attachment(w, cast.eid, {"asset_version_id": vid}, meta())
    run_until_idle()
    v = AssetVersion.objects.get(id=vid)
    coll = v.asset.collection_id
    aid = str(v.asset_id)

    def probe(who):
        a = actor_for(who)
        return {"version": lambda: assets.get_version(a, vid), "preview": lambda: assets.fetch_asset(a, vid, "preview"),
                "download": lambda: assets.fetch_asset(a, vid, "download"), "text": lambda: assets.extracted_text(a, vid)}

    # 작성자는 모두 열린다
    assert assets.fetch_asset(w, vid, "download").status_code == 200
    assert [x["id"] for x in assets.list_assets(w, coll)] == [aid]
    assert search_records(w, SearchQuery(q="청색")).total == 1
    for who in cast.people.values():
        for name, call in probe(who).items():
            with pytest.raises(NotFoundError):
                call()
        assert assets.list_assets(actor_for(who), coll) == []
        assert search_records(actor_for(who), SearchQuery(q="청색")).total == 0
        assert search_records(actor_for(who), SearchQuery(q="메모")).total == 0
    # 제출하면 로그인 사용자 전원이 읽는다(A-55)
    ex().submit_experiment(w, cast.eid, 0, meta())
    for who in cast.people.values():
        a = actor_for(who)
        assert assets.get_version(a, vid)["id"] == vid
        assert assets.fetch_asset(a, vid, "download").status_code == 200
        assert "청색" in assets.extracted_text(a, vid)
        assert [x["id"] for x in assets.list_assets(a, coll)] == [aid]
        assert search_records(a, SearchQuery(q="청색")).total == 1
    # 연결을 지우면(작성자 편집) 다시 올린 사람만
    att = ex().get_experiment(w, cast.eid)["attachments"][0]["id"]
    ex().remove_attachment(w, cast.eid, att, meta())
    with pytest.raises(NotFoundError):
        assets.get_version(actor_for(cast.people["author"]), vid)
    assert assets.get_version(w, vid)["id"] == vid


def test_uploaded_but_unattached_original_is_private_and_cannot_be_attached_by_others(cast):
    from apps.core.errors import NotFoundError

    vid = attach_file(cast.world.writer, cast.eid, "미첨부.png")
    other = cast.people["author"]
    mine = make(other, cast.world)
    with pytest.raises(NotFoundError):
        ex().add_attachment(actor_for(other), mine, {"asset_version_id": vid}, meta())


def test_api_discard_and_submit_shapes(api, world):
    a = api()
    assert a.post("/api/v1/experiments", {"project_id": str(world.project)}, key="x").status_code == 403  # 비로그인
    a.login("writer")
    res = a.post("/api/v1/experiments", {"project_id": str(world.project), "work_date": "2026-04-01"}, key="c1")
    assert res.status_code == 201 and res.json()["data"]["code"] == "P-1-T260401"
    eid = res.json()["data"]["id"]
    assert a.post(f"/api/v1/experiments/{eid}/discard", {}, key="d0").status_code == 422
    res = a.post(f"/api/v1/experiments/{eid}/discard", {"reason": "잘못 만듦"}, key="d1")
    assert res.status_code == 200 and res.json()["data"] == {"id": eid, "status": "VOID", "row_version": 1}
    assert a.get(f"/api/v1/experiments/{eid}").status_code == 404
    assert a.get(f"/api/v1/experiments?project_id={world.project}").json()["data"] == []
    res = a.post("/api/v1/experiments", {"project_id": str(world.project)}, key="c2").json()["data"]["id"]
    sub = a.post(f"/api/v1/experiments/{res}/submit", {"expected_row_version": 0}, key="s1")
    assert sub.json()["data"]["status"] == "SUBMITTED"
    assert a.post(f"/api/v1/experiments/{res}/discard", {"reason": "x"}, key="d2").status_code == 409


# ---- 보안 검토 보강: 숨긴 원본은 어디에도 연결·열람할 수 없다 ----

@pytest.fixture
def hidden(cast):
    """writer의 초안 실험에 붙은 원본(제출 전). 반환: 버전 ID."""
    vid = attach_file(cast.world.writer, cast.eid, "비공개.png")
    ex().add_attachment(actor_for(cast.world.writer), cast.eid, {"asset_version_id": vid}, meta())
    return vid


def test_hidden_version_cannot_be_linked_to_documents_or_notes_by_others(cast, hidden):
    from apps.catalog import services as cat
    from apps.core.errors import NotFoundError
    from apps.imports.extraction_insert import _attached_version
    from apps.notes import submission
    from apps.notes.contracts import DraftCreateInput
    from apps.notes.models import DraftAttachment
    from apps.notes import services as notes
    from tests.integration.test_submission import grant
    import datetime as dt

    other = cast.people["author"]
    grant(other, cast.world.project, "notes.read", "notes.create", "notes.edit", "notes.submit", "notes.draft.read", "notes.amend")
    o = actor_for(other)
    coll = cat.create_collection(o, {"scope": "PERSONAL", "name": "내 자료"}, meta())
    doc = cat.register_document(o, {"collection_id": coll, "type": "COA", "title": "d"}, meta())
    note = notes.create_note(o, DraftCreateInput(project_id=cast.world.project, work_date=dt.date(2026, 10, 18)), meta())
    with pytest.raises(NotFoundError):
        cat.add_document_version(o, doc, {"revision_code": "R1", "asset_version_id": hidden}, meta())
    with pytest.raises(NotFoundError):
        submission.add_attachment(o, note.note_id, {"asset_version_id": hidden}, meta())
    DraftAttachment.objects.create(note_id=note.note_id, asset_version_id=hidden, added_by_id=other.id)  # 우회로 끼워 넣어도 추출은 404
    from apps.notes.models import Note

    with pytest.raises(NotFoundError):
        _attached_version(o, Note.objects.get(id=note.note_id), hidden)
    # 올린 사람은 자기 노트에 붙일 수 있고, 제출 뒤에는 남도 붙일 수 있다
    w = actor_for(cast.world.writer)
    mine = notes.create_note(w, DraftCreateInput(project_id=cast.world.project, work_date=dt.date(2026, 10, 18)), meta())
    submission.add_attachment(w, mine.note_id, {"asset_version_id": hidden}, meta())
    ex().submit_experiment(w, cast.eid, 0, meta())
    cat.add_document_version(o, doc, {"revision_code": "R1", "asset_version_id": hidden}, meta())


def test_audit_listing_hides_draft_experiment_and_hidden_upload_events(cast, hidden):
    from apps.audit.queries import list_events

    def seen(user):
        return {(e["action"], e["resource_type"]) for e in list_events(actor_for(user), {})}

    w = actor_for(cast.world.writer)
    ex().update_experiment(w, cast.eid, {"purpose": "비밀"}, 0, meta())
    mine = seen(cast.world.writer)
    assert {("experiment.created", "experiment"), ("experiment.updated", "experiment"), ("experiment.attachment_added", "experiment"),
            ("asset.uploaded", "asset_version")} <= mine
    for who in cast.people.values():
        got = seen(who)
        assert not {a for a, t in got if t == "experiment"} and ("asset.uploaded", "asset_version") not in got
    ex().submit_experiment(w, cast.eid, 1, meta())
    for who in cast.people.values():
        got = seen(who)
        assert ("experiment.submitted", "experiment") in got and ("asset.uploaded", "asset_version") in got


def test_handover_does_not_reveal_draft_experiment(cast):
    from apps.notes import services as notes
    from apps.notes.models import Note
    from apps.search.indexing import index_draft
    from apps.search.models import SearchDocument

    v = complete_draft(cast.world, primary_experiment_state="LINKED", primary_experiment_id=str(cast.eid), experiment_none_reason=None)
    code = ex().get_experiment(actor_for(cast.world.writer), cast.eid)["code"]
    index_draft(Note.objects.get(id=v.note_id))
    assert code in SearchDocument.objects.get(owner_id=v.note_id).codes
    Note.objects.filter(id=v.note_id).update(responsible_user_id=cast.people["author"].id)  # 인계
    note = Note.objects.select_related("project").get(id=v.note_id)
    shown = notes._view(note, note.draft).content["primary_experiment"]
    assert shown["code"] == "" and shown["title"] == "비공개 초안 실험"
    index_draft(note)
    assert code not in SearchDocument.objects.get(owner_id=v.note_id).codes


def test_hiding_is_per_version(cast, hidden):
    import io

    from apps.assets import services as assets
    from apps.assets.contracts import UploadInput
    from apps.assets.models import AssetVersion
    from apps.core.errors import NotFoundError
    from apps.jobs.worker import run_until_idle
    from tests import files

    w, other = actor_for(cast.world.writer), actor_for(cast.people["author"])
    ex().submit_experiment(w, cast.eid, 0, meta())  # v1 공개
    asset_id = AssetVersion.objects.get(id=hidden).asset_id
    uid = assets.begin_upload(w, UploadInput(None, "비공개.png", len(files.PNG), asset_id), meta())
    assets.write_upload_content(w, uid, io.BytesIO(files.PNG))
    assets.complete_upload(w, uid, meta())
    run_until_idle()
    v2 = assets.upload_result(w, uid)["version_id"]  # 아직 어디에도 안 붙은 새 버전
    assert assets.get_version(other, hidden)["id"] == hidden
    with pytest.raises(NotFoundError):
        assets.get_version(other, v2)
    assert assets.get_version(w, v2)["id"] == v2
    coll = AssetVersion.objects.get(id=hidden).asset.collection_id
    assert [x["version_id"] for x in assets.list_assets(other, coll)] == [hidden]
