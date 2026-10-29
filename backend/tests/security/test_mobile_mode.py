"""T14 — FR-017 / AT-042, AT-043. REVIEW_ONLY 세션은 직접 API 요청도 막는다."""
import pytest

from tests.conftest import TEST_PASSWORD, Api, actor_for, meta
from tests.integration.test_submission import complete_draft, grant, submit

pytestmark = pytest.mark.django_db

IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148"


@pytest.fixture
def world(make_user, settings, tmp_path):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None
    admin = make_user("admin", admin=True)
    project = create_project(actor_for(admin), ProjectInput("P-1", "합성"), meta())
    writer, reviewer = make_user("writer"), make_user("reviewer")
    for u in (writer, reviewer):
        grant(u, project, "notes.read", "notes.create", "notes.edit", "notes.submit", "notes.draft.read", "comments.write", "exports.create")
    grant(reviewer, project, "notes.review")
    return type("W", (), {"admin": admin, "project": project, "writer": writer, "reviewer": reviewer})


def mobile_login(name, ua=None, mode=None):
    a = Api()
    a.client.defaults["HTTP_USER_AGENT"] = ua or "Mozilla/5.0 (Windows NT 10.0) Desktop"
    body = {"login_name": name, "password": TEST_PASSWORD}
    if mode:
        body["mode"] = mode
    res = a.post("/api/v1/auth/login", body)
    a.csrf = a.client.cookies["csrftoken"].value
    assert res.status_code == 200
    return a, res.json()["data"]["mode"]


def test_mode_is_chosen_at_login_and_mobile_ua_forces_review_only(world):
    assert mobile_login("writer")[1] == "WORKSPACE"
    assert mobile_login("writer", mode="REVIEW_ONLY")[1] == "REVIEW_ONLY"
    assert mobile_login("writer", ua=IPHONE)[1] == "REVIEW_ONLY"
    # 모바일 기기에서 작업 모드를 요청해도 올려 주지 않는다
    assert mobile_login("writer", ua=IPHONE, mode="WORKSPACE")[1] == "REVIEW_ONLY"


def test_review_only_blocks_writes_even_via_direct_api(world):
    v = complete_draft(world)
    a, mode = mobile_login("writer", mode="REVIEW_ONLY")
    assert mode == "REVIEW_ONLY"
    blocked = [
        a.patch(f"/api/v1/notes/{v.note_id}/draft", {"title": "모바일 수정"}, key="1", headers={"HTTP_IF_MATCH": v.etag}),
        a.post("/api/v1/notes", {"project_id": str(world.project)}, key="2"),
        a.post(f"/api/v1/notes/{v.note_id}/lifecycle", {"action": "VOID", "reason": "x"}, key="3"),
        a.post("/api/v1/projects", {"code": "M", "name": "m"}, key="4"),
        a.put(
            f"/api/v1/users/{world.writer.id}/access",
            {"system": {"roles": [], "custom": []}, "projects": [], "expected_authz_epoch": 0, "reason": "x"}, key="5",
        ),
        a.post("/api/v1/exports", {"scope_type": "NOTE", "scope_id": str(v.note_id)}, key="6"),
        a.post("/api/v1/assets/uploads", {"collection_id": str(world.project), "filename": "a.txt", "byte_size": 1}, key="7"),
        a.post(f"/api/v1/notes/{v.note_id}/restore-checkpoint", {"checkpoint_id": str(v.note_id), "expected_version": 1}, key="8"),
    ]
    for res in blocked:
        assert res.status_code == 403 and res.json()["error"]["code"] == "MODE_RESTRICTED", res.content
    # 초안이 실제로 바뀌지 않았다
    from apps.notes.services import get_draft

    assert get_draft(actor_for(world.writer), v.note_id)["title"] == "업무 결과 기록"


def test_review_only_allows_reading_review_and_comments(world):
    from apps.reviews.models import ReviewRequest

    v = complete_draft(world)
    rev = submit(world, v)
    r, mode = mobile_login("reviewer", ua=IPHONE)
    assert r.get(f"/api/v1/notes/{v.note_id}/revisions/{rev.id}").status_code == 200
    assert r.get("/api/v1/search?q=업무").json()["data"]["total"] >= 1
    assert r.post(f"/api/v1/notes/{v.note_id}/comments", {"text": "모바일 의견"}, key="c").status_code == 201
    auth = r.post("/api/v1/auth/reauthenticate", {"password": TEST_PASSWORD}).json()["data"]["auth_event_id"]
    review = ReviewRequest.objects.get(note_revision_id=rev.id)
    res = r.post(f"/api/v1/reviews/{review.id}/decisions", {
        "expected_review_version": 0, "target_revision_id": str(rev.id), "decision": "APPROVE", "auth_event_id": auth}, key="d")
    assert res.status_code == 200


def test_review_only_blocks_source_download(world):
    a, _ = mobile_login("writer", mode="REVIEW_ONLY")
    from apps.core.contracts import ActorContext, SessionMode
    from apps.core.errors import DomainError
    from apps.authorization.services import authorize
    from apps.core.contracts import ResourceRef

    actor = ActorContext(world.admin.id, "s", SessionMode.REVIEW_ONLY, 0)
    for action in ("assets.download", "exports.create", "notes.edit", "permissions.manage"):
        with pytest.raises(DomainError) as e:
            authorize(actor, action, ResourceRef("project", world.project))
        assert e.value.code == "MODE_RESTRICTED"


def test_mode_cannot_be_raised_within_session(world):
    a, mode = mobile_login("writer", mode="REVIEW_ONLY")
    res = a.client.get("/api/v1/me", HTTP_X_SESSION_MODE="WORKSPACE")
    assert res.json()["data"]["mode"] == "REVIEW_ONLY"
    me = a.get("/api/v1/me").json()["data"]
    assert me["mode"] == "REVIEW_ONLY" and me["device_control"] is False


def test_review_only_note_detail_lists_no_write_actions(world):
    v = complete_draft(world)
    a, _ = mobile_login("writer", mode="REVIEW_ONLY")
    res = a.get(f"/api/v1/notes/{v.note_id}")
    assert res.status_code == 200 and res.json()["data"]["allowed_actions"] == []


def test_review_only_can_mark_notifications_read_in_bulk(world):
    submit(world, complete_draft(world))
    r, _ = mobile_login("reviewer", ua=IPHONE)
    res = r.post("/api/v1/notifications/read", {})
    assert res.status_code == 200 and res.json()["data"]["updated"] == 1


def test_review_only_reads_but_cannot_save_home_layout(world):
    import uuid

    a, mode = mobile_login("writer", ua=IPHONE)
    assert mode == "REVIEW_ONLY"
    assert a.get("/api/v1/me/home-layout").status_code == 200
    res = a.put("/api/v1/me/home-layout", {"order": [], "hidden": []}, key=uuid.uuid4().hex)
    assert res.status_code == 403
    assert res.json()["error"]["code"] == "MODE_RESTRICTED"
