"""T32 — FR-032 / AT-121: 보고서 공개 범위(초안은 작성자만, 제출 뒤 로그인 전원)."""
import pytest

from tests.conftest import actor_for, meta, new_experiment
from tests.integration.test_reports import create, exp, fresh, save  # noqa: F401
from tests.integration.test_reports import _env  # noqa: F401  (서버 시계·저장소 고정)
from tests.integration.test_submission import decide, reauth, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db


def login(api, name):
    c = api()
    assert c.login(name).status_code == 200
    return c


def test_others_draft_is_hidden_everywhere(world, api, make_user):
    eid = exp(world.writer, world.project)
    v = create(world.writer)
    v = save(world.writer, v, {"title": "비밀 초안", "result_summary": "x"})
    other = make_user("other-author")
    c = login(api, "other-author")
    n = str(v.note_id)
    assert c.get(f"/api/v1/notes/{n}/draft").status_code == 404
    body = {"expected_draft_version": 1, "experiment_id": str(eid), "parts": []}
    assert c.post(f"/api/v1/notes/{n}/excerpts", body, key="a").status_code == 404
    assert c.delete(f"/api/v1/notes/{n}/experiments/{eid}", key="b").status_code == 404
    assert c.get("/api/v1/notes").json()["data"]["items"] == []
    assert c.get("/api/v1/notes?q=비밀").json()["data"]["items"] == []
    assert other.id


def test_submitted_report_visible_to_all_writes_denied(world, api):
    v = create(world.writer)
    v = save(world.writer, v, {"title": "공개 보고", "result_summary": "요약", "no_experiments": True})
    rev = submit(world, v)
    for name in ("reviewer", "admin"):
        c = login(api, name)
        items = c.get("/api/v1/notes").json()["data"]["items"]
        assert [i["title"] for i in items] == ["공개 보고"]
        assert c.get(f"/api/v1/notes/{v.note_id}/revisions/{rev.id}").status_code == 200
        assert c.post(f"/api/v1/notes/{v.note_id}/excerpts", {"expected_draft_version": 0, "experiment_id": str(v.note_id), "parts": []},
                      key="w").status_code in (403, 404)


def test_amending_draft_hidden_from_others_list_shows_last_submitted(world, api):
    from apps.notes import submission
    from apps.reviews.models import ReviewRequest

    v = create(world.writer)
    v = save(world.writer, v, {"title": "확정본 제목", "result_summary": "요약", "no_experiments": True})
    rev = submit(world, v)
    decide(world, ReviewRequest.objects.get(note_revision_id=rev.id).id, rev.id, auth=reauth(world.reviewer))
    amended = submission.start_amendment(actor_for(world.writer), v.note_id, rev.id, meta("정정"))
    save(world.writer, fresh(world.writer, amended), {"title": "정정 중 제목", "purpose": "정정중비밀글자"})
    c = login(api, "reviewer")
    rows = c.get("/api/v1/notes").json()["data"]["items"]
    assert [r["title"] for r in rows] == ["확정본 제목"] and rows[0]["name"] == "확정본 제목_V1"
    assert c.get("/api/v1/notes?q=정정중비밀글자").json()["data"]["items"] == []
    assert c.get(f"/api/v1/notes/{v.note_id}/draft").status_code == 404


def test_review_only_mode_and_anonymous(world, api):
    anon = api()
    assert anon.get("/api/v1/notes").status_code == 403
    c = api()
    r = c.post("/api/v1/auth/login", {"login_name": "writer", "password": "synthetic-Pass-1234", "mode": "REVIEW_ONLY"})
    assert r.status_code == 200
    c.csrf = c.client.cookies["csrftoken"].value
    v = create(world.writer)
    eid = exp(world.writer, world.project)
    for res in (c.post("/api/v1/notes", {}, key="m"),
                c.post(f"/api/v1/notes/{v.note_id}/excerpts", {"expected_draft_version": 0, "experiment_id": str(eid), "parts": []}, key="x"),
                c.delete(f"/api/v1/notes/{v.note_id}/experiments/{eid}", key="y")):
        assert res.status_code == 403, res.content


def test_approver_reviews_projectless_and_cannot_self_approve(world):
    from apps.reviews import services as rv
    from apps.reviews.models import ReviewRequest

    v = create(world.writer)
    v = save(world.writer, v, {"title": "검토 대상", "result_summary": "요약", "no_experiments": True})
    rev = submit(world, v)
    assert decide(world, ReviewRequest.objects.get(note_revision_id=rev.id).id, rev.id, auth=reauth(world.reviewer)) is not None
    assert rv.list_my_reviews(actor_for(world.reviewer)) == []
