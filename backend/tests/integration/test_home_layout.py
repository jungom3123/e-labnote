"""T27 — 홈 런처 사용자별 아이콘 순서·숨김 (home-launcher-spec 7·8장 / AT-083)."""
import uuid

import pytest

from apps.core.errors import ValidationFailedError
from tests.conftest import actor_for, meta

pytestmark = pytest.mark.django_db

DEFAULT = ["daily", "search", "templates", "reviews", "notifications", "projects",
           "catalog", "formulations", "analytics", "permissions", "audit", "operations", "overview", "tickets"]


def get(user):
    from apps.accounts.home_layout import get_layout

    return get_layout(actor_for(user))


def put(user, order, hidden):
    from apps.accounts.home_layout import set_layout

    return set_layout(actor_for(user), {"order": order, "hidden": hidden}, meta())


def rejected(user, body):
    from apps.accounts.home_layout import set_layout

    with pytest.raises(ValidationFailedError) as e:
        set_layout(actor_for(user), body, meta())
    return e.value.fields


def test_default_layout(make_user):
    assert get(make_user("a")) == {"order": DEFAULT, "hidden": [], "shortcuts": None}


def test_put_replaces_and_returns_normalized(make_user):
    a = make_user("a")
    expected = ["audit", "daily"] + [i for i in DEFAULT if i not in ("audit", "daily")]
    assert put(a, ["audit", "daily"], []) == {"order": expected, "hidden": [], "shortcuts": None}
    assert get(a)["order"] == expected


def test_unknown_id_rejected(make_user):
    fields = rejected(make_user("a"), {"order": ["daily", "xyz"], "hidden": []})
    assert fields == {"order": "알 수 없는 화면 ID: xyz"}


def test_duplicates_rejected(make_user):
    a = make_user("a")
    assert rejected(a, {"order": ["daily", "daily"], "hidden": []}) == {"order": "같은 화면이 두 번 있어요: daily"}
    assert rejected(a, {"order": [], "hidden": ["search", "search"]}) == {"hidden": "같은 화면이 두 번 있어요: search"}


def test_non_list_and_extra_keys_rejected(make_user):
    a = make_user("a")
    assert rejected(a, {"order": "daily", "hidden": []}) == {"order": "화면 ID 목록이어야 해요."}
    assert rejected(a, {"order": [], "hidden": [], "foo": 1}) == {"body": "알 수 없는 항목: foo"}
    assert "order" in rejected(a, {})
    assert "hidden" in rejected(a, {})
    assert "order" in rejected(a, {"order": ["daily", 3], "hidden": []})


def test_hidden_persists_and_is_per_user(make_user):
    a, b = make_user("a"), make_user("b")
    put(a, DEFAULT, ["audit"])
    assert get(a)["hidden"] == ["audit"]
    assert get(b)["hidden"] == []


def test_new_registry_id_is_appended(make_user, monkeypatch):
    from apps.accounts import home_layout

    a = make_user("a")
    put(a, ["audit"], [])
    monkeypatch.setattr(home_layout, "LAUNCHER_IDS", (*DEFAULT, "zzz"))
    assert get(a)["order"][-1] == "zzz"


def test_removed_registry_id_is_dropped_on_read(make_user, monkeypatch):
    from apps.accounts import home_layout

    a = make_user("a")
    put(a, DEFAULT, ["audit"])
    monkeypatch.setattr(home_layout, "LAUNCHER_IDS", tuple(i for i in DEFAULT if i != "audit"))
    got = get(a)
    assert "audit" not in got["order"] and got["hidden"] == []


def test_hidden_does_not_change_capabilities(make_user):
    from apps.authorization.services import capabilities

    a = make_user("a", admin=True)
    before = capabilities(actor_for(a))
    put(a, DEFAULT, ["permissions"])
    assert capabilities(actor_for(a)) == before


def test_no_audit_event(make_user):
    from apps.audit.models import AuditEvent

    a = make_user("a")
    n = AuditEvent.objects.count()
    put(a, ["audit"], ["search"])
    assert AuditEvent.objects.count() == n


def test_http_round_trip(api, make_user):
    make_user("kim")
    c = api()
    c.login("kim")
    res = c.put("/api/v1/me/home-layout", {"order": ["audit"], "hidden": ["search"]}, key=uuid.uuid4().hex)
    assert res.status_code == 200
    got = c.get("/api/v1/me/home-layout")
    assert got.status_code == 200
    assert got.json() == res.json()
    assert got.json()["data"]["hidden"] == ["search"]
    assert got["Cache-Control"] == "private, no-store"


def test_overview_is_appended_to_old_saved_layout(make_user):  # AT-237 ⑫
    from apps.accounts.home_layout import LAUNCHER_IDS
    from apps.accounts.models import HomeLayout

    a = make_user("a")
    old = [i for i in DEFAULT if i not in ("overview", "tickets")]  # 티켓(T52)도 같은 방식으로 뒤에 붙는다
    HomeLayout.objects.create(user_id=a.id, order=old[::-1], hidden=[])
    assert LAUNCHER_IDS[-2:] == ("overview", "tickets") and get(a)["order"] == old[::-1] + ["overview", "tickets"]


def test_shortcuts_up_to_five_kept_when_absent(make_user):
    """T56: 사이드바 바로 가기는 0~5개를 고르고, 순서만 저장할 때(shortcuts 없음)는 그대로 둔다. null은 기본(홈 앞 5개)."""
    from apps.accounts.home_layout import set_layout

    a = make_user("a")
    assert set_layout(actor_for(a), {"order": DEFAULT, "hidden": [], "shortcuts": ["audit", "daily"]}, meta())["shortcuts"] == ["audit", "daily"]
    put(a, DEFAULT, [])
    assert get(a)["shortcuts"] == ["audit", "daily"]
    assert set_layout(actor_for(a), {"order": DEFAULT, "hidden": [], "shortcuts": []}, meta())["shortcuts"] == []
    assert set_layout(actor_for(a), {"order": DEFAULT, "hidden": [], "shortcuts": None}, meta())["shortcuts"] is None
    assert get(make_user("b"))["shortcuts"] is None


def test_shortcuts_rejected(make_user):
    a = make_user("a")
    base = {"order": DEFAULT, "hidden": []}
    assert rejected(a, {**base, "shortcuts": DEFAULT[:6]}) == {"shortcuts": "바로 가기는 5개까지 고를 수 있어요."}
    assert rejected(a, {**base, "shortcuts": ["xyz"]}) == {"shortcuts": "알 수 없는 화면 ID: xyz"}
    assert rejected(a, {**base, "shortcuts": ["daily", "daily"]}) == {"shortcuts": "같은 화면이 두 번 있어요: daily"}
    assert rejected(a, {**base, "shortcuts": "daily"}) == {"shortcuts": "화면 ID 목록이어야 해요."}
