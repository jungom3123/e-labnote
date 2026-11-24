"""T53-a 링크 멘션 해석·제목 (FR-035, A-218·A-219, D-89). AT-248·AT-249·AT-250(서버 부분)."""
import pytest

from apps.core.errors import NotFoundError, ValidationFailedError
from tests.conftest import actor_for, meta, new_experiment


def svc():
    from apps.mentions import services

    return services


@pytest.fixture
def world(make_user):
    from apps.projects import services as projects
    from apps.tickets import services as tickets

    owner, other = make_user(), make_user()
    a = actor_for(owner)
    pid = projects.create_project(a, projects.ProjectInput("MN1", "멘션 시험"), meta())
    key = tickets.create_ticket(a, {"project_id": str(pid), "title": "경도 재측정"}, meta())["key"]
    return owner, other, pid, key


def test_resolves_app_urls_to_mention_attrs(world):  # AT-248
    owner, _, pid, key = world
    a = actor_for(owner)
    got = svc().resolve(a, f"http://127.0.0.1:5173/#/tickets/{key.lower()}")
    assert (got["kind"], got["id"], got["label"]) == ("ticket", key, f"{key} 경도 재측정")
    eid = new_experiment(owner, pid, title="상도 경도 시험")
    assert svc().resolve(a, f"#/experiments/{eid}") == {"kind": "experiment", "id": str(eid), "label": "상도 경도 시험", "version_id": None}
    for bad in ("https://example.com/page", "#/daily", "#/tickets/", "그냥 글자"):
        with pytest.raises(ValidationFailedError):
            svc().resolve(a, bad)


def test_draft_experiment_is_not_mentionable_and_hidden_one_is_not_found(world, make_user):
    from apps.mentions.services import NotSubmittedError

    owner, other, pid, _ = world
    draft = new_experiment(owner, pid, submit=False, title="초안")
    with pytest.raises(NotSubmittedError):
        svc().resolve(actor_for(owner), f"#/experiments/{draft}")
    with pytest.raises(NotFoundError):  # 남의 초안은 있는지도 숨긴다
        svc().resolve(actor_for(other), f"#/experiments/{draft}")


def test_labels_follow_current_title_and_hide_invisible(world):  # AT-249·AT-250
    from apps.tickets import services as tickets

    owner, other, pid, key = world
    draft = new_experiment(owner, pid, submit=False, title="비밀 초안")
    tickets.update_ticket(actor_for(owner), key, {"title": "새 제목"}, 0, meta())
    refs = [f"ticket:{key}", f"experiment:{draft}", "note:00000000-0000-0000-0000-000000000000"]
    got = svc().labels(actor_for(other), refs)
    assert got[f"ticket:{key}"] == {"visible": True, "label": f"{key} 새 제목"}
    assert got[f"experiment:{draft}"] == {"visible": False, "label": None}
    assert got[refs[2]]["visible"] is False
    with pytest.raises(ValidationFailedError):
        svc().labels(actor_for(other), ["page:1"])


def test_body_accepts_mention_nodes_only_in_known_shape():
    from apps.notes.body import lines, validate

    ok = {"type": "doc", "content": [{"type": "paragraph", "content": [
        {"type": "text", "text": "근거 "}, {"type": "mention", "attrs": {"kind": "ticket", "id": "MN1-1", "label": "MN1-1 작업", "version_id": None}}]}]}
    assert validate(ok) == ok
    assert any("MN1-1 작업" in line for line in lines(ok))
    for attrs in ({"kind": "page", "id": "x", "label": "y"}, {"kind": "ticket", "id": "", "label": "y"}, {"kind": "ticket", "id": "x", "label": "y", "href": "z"}):
        bad = {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "mention", "attrs": attrs}]}]}
        with pytest.raises(ValidationFailedError):
            validate(bad)


def test_http_resolve_and_labels(api, world):
    owner, _, _, key = world
    c = api()
    c.login(owner.login_name)
    res = c.post("/api/v1/mentions/resolve", {"url": f"#/tickets/{key}"})
    assert res.status_code == 200 and res.json()["data"]["id"] == key
    got = c.get(f"/api/v1/mentions/labels?refs=ticket:{key}").json()["data"]
    assert got[f"ticket:{key}"]["visible"] is True
    assert c.post("/api/v1/mentions/resolve", {"url": "#/tickets/NOPE-9"}).status_code == 404
