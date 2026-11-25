"""T52 티켓 (FR-034, A-216·A-217, D-86·D-87). AT-240~AT-244."""
from dataclasses import replace

import pytest

from apps.core.contracts import SessionMode
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from tests.conftest import actor_for, meta, new_ticket


def svc():
    from apps.tickets import services

    return services


@pytest.fixture
def project(make_user):
    from apps.projects import services as projects

    owner = make_user()
    pid = projects.create_project(actor_for(owner), projects.ProjectInput("TK1", "티켓 시험"), meta())
    return pid


def make(user, project, **data):
    return new_ticket(user, project, data.pop("title", "작업"), **data)


def test_keys_count_up_per_project_and_deleted_numbers_are_not_reused(make_user, project):  # AT-240
    from apps.projects import services as projects

    u = make_user()
    a = actor_for(u)
    assert make(u, project)["key"] == "TK1-1"
    second = make(u, project)
    assert second["key"] == "TK1-2"
    svc().delete_ticket(a, "tk1-2", meta())  # 키는 대소문자를 가리지 않는다
    assert make(u, project)["key"] == "TK1-3"
    other = projects.create_project(a, projects.ProjectInput("TK2", "다른 프로젝트"), meta())
    assert make(u, other)["key"] == "TK2-1"
    assert [t["key"] for t in svc().list_tickets(a, project_id=str(project))] == ["TK1-3", "TK1-1"]  # 기본: 키 내림차순, 삭제 제외
    assert svc().get_ticket(a, "TK1-2")["deleted"] is True


def test_defaults_and_detail_fields(make_user, project):
    u = make_user()
    key = make(u, project, title="  경도 재측정  ")["key"]
    t = svc().get_ticket(actor_for(u), key)
    assert (t["title"], t["status"], t["priority"], t["assignee"], t["reporter"]["id"]) == ("경도 재측정", "TODO", "MEDIUM", svc()._person(u), str(u.id))
    assert t["project"]["code"] == "TK1" and t["row_version"] == 0 and t["deleted"] is False


def test_review_only_and_roleless_users_cannot_write(make_user, project):  # AT-241
    from apps.authorization.models import PermissionGrant

    u = make_user()
    make(u, project)
    review = replace(actor_for(u), mode=SessionMode.REVIEW_ONLY)
    with pytest.raises(PermissionDeniedError):
        svc().create_ticket(review, {"work_area_id": svc().get_ticket(review, "TK1-1")["work_area"]["id"], "title": "x", "assignee_id": str(u.id)}, meta())
    assert len(svc().list_tickets(review)) == 1  # 검토 전용도 보기는 된다

    nobody = make_user()
    PermissionGrant.objects.filter(user=nobody, action="role.author").delete()
    with pytest.raises(PermissionDeniedError):
        make(nobody, project)
    approver = make_user(approver=True)
    assert make(approver, project)["key"] == "TK1-2"


def test_only_reporter_or_manager_deletes(make_user, project):
    reporter, other, manager = make_user(), make_user(), make_user(admin=True)
    k1, k2 = make(reporter, project)["key"], make(reporter, project)["key"]
    with pytest.raises(PermissionDeniedError):
        svc().delete_ticket(actor_for(other), k1, meta())
    svc().delete_ticket(actor_for(reporter), k1, meta())
    svc().delete_ticket(actor_for(manager), k2, meta())
    assert svc().list_tickets(actor_for(other)) == []


def test_sorting_by_due_priority_assignee_puts_blanks_last(make_user, project):  # AT-242
    u = make_user()
    kim, lee = make_user(), make_user()
    kim.display_name, lee.display_name = "가나다", "라마바"
    kim.save(), lee.save()
    make(u, project, title="a", due_date="2026-12-05", priority="LOW", assignee_id=str(lee.id))
    make(u, project, title="b", priority="HIGHEST")
    make(u, project, title="c", due_date="2026-12-01", priority="HIGH", assignee_id=str(kim.id))
    a = actor_for(u)
    titles = lambda **k: [t["title"] for t in svc().list_tickets(a, **k)]
    assert titles(sort="due") == ["c", "a", "b"]
    assert titles(sort="due", direction="desc") == ["a", "c", "b"]
    assert titles(sort="priority") == ["b", "c", "a"]  # 높은 것 먼저
    assert titles(sort="assignee") == ["c", "a", "b"]
    assert titles(assignee=str(kim.id)) == ["c"]
    assert titles(assignee=str(u.id)) == ["b"]
    assert titles(assignee="none") == []
    with pytest.raises(ValidationFailedError):
        svc().list_tickets(a, sort="nope")


def test_stale_update_conflicts(make_user, project):  # AT-243
    u, v = make_user(), make_user()
    key = make(u, project)["key"]
    r = svc().update_ticket(actor_for(u), key, {"title": "먼저"}, 0, meta())
    assert r.version == 1
    with pytest.raises(StateConflictError):
        svc().update_ticket(actor_for(v), key, {"title": "나중"}, 0, meta())
    assert svc().get_ticket(actor_for(v), key)["title"] == "먼저"


def test_due_before_start_and_bad_values_are_rejected(make_user, project):  # AT-244
    u = make_user()
    with pytest.raises(ValidationFailedError):
        make(u, project, start_date="2026-12-10", due_date="2026-12-01")
    key = make(u, project, start_date="2026-12-01")["key"]
    with pytest.raises(ValidationFailedError):
        svc().update_ticket(actor_for(u), key, {"due_date": "2026-11-30"}, 0, meta())
    for bad in ({"title": ""}, {"status": "BLOCKED"}, {"priority": "URGENT"}, {"due_date": "12/01"}, {"reporter_id": str(u.id)}):
        with pytest.raises(ValidationFailedError):
            svc().update_ticket(actor_for(u), key, bad, 0, meta())


def test_archived_project_is_read_only(make_user, project):
    from apps.projects import services as projects
    from apps.projects.contracts import LifecycleInput

    admin = make_user(admin=True)
    key = make(admin, project)["key"]
    projects.change_project_state(actor_for(admin), project, LifecycleInput("ARCHIVED", 0, "끝남"), meta())
    with pytest.raises(StateConflictError):
        svc().update_ticket(actor_for(admin), key, {"title": "x"}, 0, meta())
    with pytest.raises(StateConflictError):
        make(admin, project)


def test_move_changes_status_and_order(make_user, project):
    u = make_user()
    a = actor_for(u)
    k1, k2, k3 = (make(u, project, title=t)["key"] for t in "abc")
    svc().move_ticket(a, k3, "DOING", None, 0, meta())
    svc().move_ticket(a, k1, "DOING", k3, 0, meta())  # k3 앞에
    doing = [t["key"] for t in svc().list_tickets(a, sort="rank") if t["status"] == "DOING"]
    assert doing == [k1, k3]
    assert svc().get_ticket(a, k2)["status"] == "TODO"
    with pytest.raises(NotFoundError):
        svc().get_ticket(a, "TK1-99")


def test_http_create_read_update_with_idempotency(api, make_user, project):  # AT-245(서버 부분)
    u = make_user()
    c = api()
    c.login(u.login_name)
    area = c.post("/api/v1/tickets/areas", {"project_id": str(project), "name": "HTTP 업무"}, key="a-1").json()["data"]["id"]
    body = {"work_area_id": area, "title": "HTTP", "assignee_id": str(u.id)}
    res = c.post("/api/v1/tickets", body, key="t-1")
    again = c.post("/api/v1/tickets", body, key="t-1")
    assert res.status_code == 201 and again.json()["data"]["key"] == res.json()["data"]["key"] == "TK1-1"
    assert c.get("/api/v1/tickets?sort=due").json()["data"][0]["key"] == "TK1-1"
    got = c.get("/api/v1/tickets/tk1-1").json()["data"]
    upd = c.patch("/api/v1/tickets/TK1-1", {"priority": "HIGH", "expected_row_version": got["row_version"]}, key="t-2")
    assert upd.status_code == 200 and upd.json()["data"]["version"] == 1
    stale = c.patch("/api/v1/tickets/TK1-1", {"priority": "LOW", "expected_row_version": 0}, key="t-3")
    assert stale.status_code == 409
    people = c.get("/api/v1/tickets/assignees").json()["data"]
    assert any(p["id"] == str(u.id) for p in people)
    assert c.delete("/api/v1/tickets/TK1-1", key="t-4").status_code == 204
