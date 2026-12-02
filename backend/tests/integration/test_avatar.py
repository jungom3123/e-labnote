"""T56 — 프로필 사진: 내 사진을 올리고 지우며, 로그인한 사람은 모두의 사진을 읽는다(의견·사이드바 공통)."""
import base64
import uuid

import pytest

from tests.conftest import Api

pytestmark = pytest.mark.django_db

PNG = "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"\0" * 64).decode()
WEBP = "data:image/webp;base64," + base64.b64encode(b"RIFF\0\0\0\0WEBPVP8 " + b"\0" * 64).decode()


def logged_in(make_user):
    u = make_user()
    a = Api()
    a.login(u.login_name)
    return u, a


def put(a, image):
    return a.put("/api/v1/me/avatar", {"image": image}, key=uuid.uuid4().hex)


def test_set_read_and_clear(make_user):
    u, a = logged_in(make_user)
    other, b = logged_in(make_user)
    assert a.get("/api/v1/avatars").json()["data"] == {}
    res = put(a, WEBP)
    assert res.status_code == 200 and res.json()["data"] == {"image": WEBP}
    assert b.get("/api/v1/avatars").json()["data"] == {str(u.id): WEBP}  # 남의 사진도 읽는다
    put(b, PNG)
    assert put(a, None).json()["data"] == {"image": None}
    assert a.get("/api/v1/avatars").json()["data"] == {str(other.id): PNG}


@pytest.mark.parametrize("image", [
    "https://example.com/a.png",  # 주소가 아니라 그림 자체만
    "data:image/svg+xml;base64," + base64.b64encode(b"<svg/>").decode(),  # SVG는 스크립트를 담을 수 있다
    "data:image/png;base64," + base64.b64encode(b"GIF89a" + b"\0" * 8).decode(),  # 형식과 내용이 다르다
    "data:image/png;base64,@@@",
    "data:image/jpeg;base64," + base64.b64encode(b"\xff\xd8\xff" + b"\0" * 40_000).decode(),  # 32KB 넘음
    3,
], ids=["url", "svg", "mismatch", "bad-base64", "large", "number"])
def test_rejects_non_images_and_large(make_user, image):
    _, a = logged_in(make_user)
    res = put(a, image)
    assert res.status_code == 422
    assert "image" in res.json()["error"]["fields"]


def test_requires_login():
    assert Api().get("/api/v1/avatars").status_code in (401, 403)
