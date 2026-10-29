"""T11 — FR-014, NFR-001 / AT-035, AT-036, AT-037(재색인)."""
import io

import pytest

from tests.conftest import actor_for, grant_author, meta
from tests.integration.test_submission import complete_draft, decide, grant, open_review, submit

pytestmark = pytest.mark.django_db


def search(user, q="", **filters):
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records

    return search_records(actor_for(user), SearchQuery(q=q, **filters))


def ids(page):
    return [i["note_id"] or i["asset_version_id"] for i in page.items]


@pytest.fixture
def world(make_user, settings, tmp_path):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None
    admin = make_user("admin", admin=True)
    a = create_project(actor_for(admin), ProjectInput("P-A", "합성"), meta())
    b = create_project(actor_for(admin), ProjectInput("P-B", "비공개 과제"), meta())
    grant_author(admin, a)
    writer, reviewer, reader = make_user("writer"), make_user("reviewer"), make_user("reader")
    for p in (a, b):
        grant(writer, p, "notes.read", "notes.create", "notes.edit", "notes.submit", "notes.draft.read", "notes.amend")
        grant(reviewer, p, "notes.read", "notes.review")
    grant(reader, a, "notes.read")
    return type("W", (), {"admin": admin, "project": a, "a": a, "b": b, "writer": writer, "reviewer": reviewer, "reader": reader})


def finalized(world, project, **extra):
    world.project = project
    v = complete_draft(world, **extra)
    rev = submit(world, v)
    decide(world, open_review(rev.id).id, rev.id)
    return v


def experiment(world, project, code):
    from apps.catalog.services import register_experiment

    return register_experiment(actor_for(world.admin), {"project_id": project, "code": code, "title": f"실험 {code}"}, meta())


def test_exact_code_match_ranks_first_and_codes_are_not_merged(world):
    e0012, e12 = experiment(world, world.a, "0012"), experiment(world, world.a, "12")
    by_code = finalized(world, world.a, title="경화 시험", primary_experiment_state="LINKED", primary_experiment_id=str(e0012),
                        experiment_none_reason=None)
    by_body = finalized(world, world.a, title="참고 기록", result_summary="0012 실험과 비교함")
    by_12 = finalized(world, world.a, title="다른 실험", primary_experiment_state="LINKED", primary_experiment_id=str(e12),
                      experiment_none_reason=None)
    res = search(world.reader, "0012")
    assert ids(res)[0] == str(by_code.note_id) and res.items[0]["match"] == "CODE"
    assert str(by_body.note_id) in ids(res)
    res12 = search(world.reader, "12")
    assert ids(res12)[0] == str(by_12.note_id)  # 12와 0012를 합치지 않는다: 정확 일치는 12만


def test_display_number_and_filters(world):
    v1 = finalized(world, world.a, title="첫 기록")
    finalized(world, world.a, title="둘째 기록")
    assert ids(search(world.reader, "P-A-0001")) == [str(v1.note_id)]
    assert len(search(world.reader, "", project_id=world.a).items) == 2
    assert len(search(world.reader, "", state="FINALIZED", work_date_from="2026-10-18", work_date_to="2026-10-18").items) == 2
    assert search(world.reader, "", author_id=world.reviewer.id).items == []


def test_private_project_is_absent_from_results_count_and_suggestions(world):
    from apps.search.services import suggest

    finalized(world, world.b, title="비공개 점도 결과")
    finalized(world, world.a, title="공개 점도 결과")
    res = search(world.reader, "점도")
    assert [i["title"] for i in res.items] == ["공개 점도 결과"] and res.total == 1
    assert all("비공개" not in s["label"] for s in suggest(actor_for(world.reader), "점도"))
    assert search(world.writer, "점도").total == 2


def test_drafts_only_visible_to_owner_or_any_grant(world, make_user):
    complete_draft(world, title="작성 중인 점도 초안")
    assert [i["title"] for i in search(world.writer, "초안").items] == ["작성 중인 점도 초안"]
    assert search(world.reader, "초안").items == []
    peer = make_user()
    grant(peer, world.a, "notes.draft.read")  # SELF
    assert search(peer, "초안").items == []


def test_old_revisions_hidden_by_default(world):
    from apps.notes import services as notes

    world.project = world.a
    v = complete_draft(world, result_summary="옛 결과 1200")
    rev1 = submit(world, v)
    decide(world, open_review(rev1.id).id, rev1.id, decision="RETURN", reason="보완")
    w = actor_for(world.writer)
    view = notes.resume_returned(w, v.note_id, meta())
    view = notes.save_draft(w, v.note_id, {"result_summary": "새 결과 1250"}, view.etag, meta())
    rev2 = submit(world, view)
    decide(world, open_review(rev2.id).id, rev2.id)
    assert search(world.reader, "옛 결과").items == []
    hist = search(world.reader, "옛 결과", include_history=True)
    assert [(i["revision_no"], i["is_latest"]) for i in hist.items] == [(1, False)]


def test_unreadable_source_extraction_is_blocked(world):
    from apps.assets import services as assets
    from apps.assets.contracts import UploadInput
    from apps.authorization.models import PermissionGrant
    from apps.catalog.services import create_collection
    from apps.jobs.worker import run_until_idle

    w = actor_for(world.writer)
    coll = create_collection(w, {"scope": "PERSONAL", "name": "개인 원본"}, meta())
    data = "원본 전용 문구 점도계 교정값".encode()
    uid = assets.begin_upload(w, UploadInput(coll, "교정.txt", len(data)), meta())
    assets.write_upload_content(w, uid, io.BytesIO(data))
    assets.complete_upload(w, uid, meta())
    run_until_idle()
    assert [i["kind"] for i in search(world.writer, "교정값").items] == ["ASSET"]
    assert search(world.reader, "교정값").items == []
    PermissionGrant.objects.create(user=world.reader, action="assets.read", scope_type="COLLECTION", scope_id=coll)
    assert search(world.reader, "교정값").total == 1


def test_revocation_applies_to_next_search(world):
    from apps.authorization.models import PermissionGrant

    finalized(world, world.a, title="회수 시험")
    assert search(world.reader, "회수").total == 1
    PermissionGrant.objects.filter(user=world.reader).delete()
    assert search(world.reader, "회수").total == 0


def test_rebuild_index_finds_same_records(world):
    from apps.search.indexing import rebuild_all
    from apps.search.models import SearchDocument

    finalized(world, world.a, title="재색인 대상")
    complete_draft(world, title="재색인 초안")
    before = sorted(ids(search(world.writer, "재색인")))
    SearchDocument.objects.all().delete()
    assert search(world.writer, "재색인").items == []
    rebuild_all()
    assert sorted(ids(search(world.writer, "재색인"))) == before and len(before) == 2


def test_search_api(api, world):
    finalized(world, world.a, title="API 검색")
    r = api()
    r.login("reader")
    res = r.get("/api/v1/search?q=API").json()["data"]
    assert res["total"] == 1 and res["items"][0]["title"] == "API 검색"
    sug = r.get("/api/v1/search/suggest?q=P-A").json()["data"]
    assert any(s["label"].startswith("P-A-0001") for s in sug)


def test_attachment_captions_are_searchable_but_filenames_are_not(world):
    from tests.integration.test_submission import _attach

    world.project = world.a
    v = complete_draft(world)
    v, _ = _attach(world, v, "기밀파일명.png", b"\x89PNG\r\n\x1a\n" + b"\0" * 32)
    rev = submit(world, v)
    decide(world, open_review(rev.id).id, rev.id)
    assert search(world.reader, "측정 원본").total == 1  # 캡션은 노트 본문의 일부
    assert search(world.reader, "기밀파일명").total == 0  # 파일명은 원본 권한으로만 보인다


def test_archived_project_records_remain_readable(world):
    """AT-052: 보관한 프로젝트의 기록은 허용 사용자에게 계속 열람·검색된다."""
    from apps.notes.services import get_revision
    from apps.projects.contracts import LifecycleInput
    from apps.projects.services import change_project_state, get_project

    v = finalized(world, world.a, title="보관 전 기록")
    a = actor_for(world.admin)
    change_project_state(a, world.a, LifecycleInput("ARCHIVED", get_project(a, world.a)["row_version"], "과제 종료 보관"), meta())
    from apps.notes.models import Note

    rev_id = Note.objects.get(id=v.note_id).latest_finalized_revision_id
    assert get_revision(actor_for(world.reader), v.note_id, rev_id)["snapshot"]["title"] == "보관 전 기록"
    assert search(world.reader, "보관 전").total == 1
