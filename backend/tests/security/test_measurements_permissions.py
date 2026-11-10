"""T28 — AT-095 권한 부분: 열람은 로그인 전원, 쓰기는 Author(수정은 만든 사람), 검토 전용 세션은 읽기만."""
import pytest

from tests.conftest import TEST_PASSWORD

pytestmark = pytest.mark.django_db
BASE = "/api/v1/measurement-items"
BODY = {"name": "점도", "unit": "cP", "kind": "NUMBER", "grade_options": []}


def login(api, user, **extra):
    a = api()
    assert a.post("/api/v1/auth/login", {"login_name": user.login_name, "password": TEST_PASSWORD, **extra}).status_code == 200
    a.csrf = a.client.cookies["csrftoken"].value
    return a


def test_approver_reads_but_cannot_write(make_user, api):
    author, approver = make_user("au"), make_user("ap", approver=True)
    iid = login(api, author).post(BASE, BODY, key="c").json()["data"]["id"]
    ap = login(api, approver)
    assert ap.get(BASE).status_code == 200 and ap.get("/api/v1/measurement-templates").status_code == 200
    tid = login(api, author).post("/api/v1/measurement-templates", {"name": "t"}, key="t").json()["data"]["id"]
    assert ap.get(f"/api/v1/measurement-templates/{tid}").status_code == 200
    for r in (ap.post(BASE, {**BODY, "name": "x"}, key="a"), ap.patch(f"{BASE}/{iid}", {"active": False}, key="b"),
              ap.post("/api/v1/measurement-templates", {"name": "t"}, key="c2")):
        assert r.status_code == 403 and r.json()["error"]["code"] == "PERMISSION_DENIED"


def test_other_author_cannot_patch_but_unauthenticated_is_rejected(make_user, api):
    owner, other = make_user("o1"), make_user("o2")
    iid = login(api, owner).post(BASE, BODY, key="c").json()["data"]["id"]
    r = login(api, other).patch(f"{BASE}/{iid}", {"unit": "x"}, key="p")
    assert r.status_code == 403 and r.json()["error"]["code"] == "PERMISSION_DENIED"
    assert api().get(BASE).status_code in (401, 403)


def test_review_only_session_reads_but_writes_are_restricted(make_user, api):
    a = login(api, make_user("rv"), mode="REVIEW_ONLY")
    assert a.get(BASE).status_code == 200
    r = a.post(BASE, BODY, key="c")
    assert r.status_code == 403 and r.json()["error"]["code"] == "MODE_RESTRICTED"


def test_review_only_blocks_patch_and_template_writes(make_user, api):
    u = make_user("rv2")
    iid = login(api, u).post(BASE, BODY, key="c").json()["data"]["id"]
    tid = login(api, u).post("/api/v1/measurement-templates", {"name": "t"}, key="t").json()["data"]["id"]
    a = login(api, u, mode="REVIEW_ONLY")
    T = "/api/v1/measurement-templates"
    for r in (a.patch(f"{BASE}/{iid}", {"active": False}, key="p"), a.post(T, {"name": "x"}, key="t2"),
              a.post(f"{T}/{tid}/versions", {"item_ids": [iid]}, key="v"), a.post(f"{T}/{tid}/retire", {}, key="r")):
        assert r.status_code == 403 and r.json()["error"]["code"] == "MODE_RESTRICTED"
    assert a.get(f"{T}/{tid}").status_code == 200
