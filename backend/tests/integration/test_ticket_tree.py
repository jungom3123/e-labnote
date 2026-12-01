"""T54 티켓 트리 (FR-036, A-221~A-224, D-91·D-92). AT-254~AT-261."""
import pytest

from apps.core.errors import PermissionDeniedError, StateConflictError, ValidationFailedError
from tests.conftest import actor_for, meta, new_ticket


def svc():
    from apps.tickets import services

    return services


def areas():
    from apps.tickets import areas

    return areas


def fields():
    from apps.tickets import fields

    return fields


@pytest.fixture
def project(make_user):
    from apps.projects import services as projects

    return projects.create_project(actor_for(make_user()), projects.ProjectInput("TR1", "트리 시험"), meta())


def area(user, project, name):
    return areas().create_area(actor_for(user), {"project_id": str(project), "name": name}, meta())["id"]


def inbox(user):
    from apps.notifications.services import list_notifications

    return [(n["kind"], n["display_number"]) for n in list_notifications(actor_for(user))]


def test_ticket_needs_work_area_and_primary_assignee(make_user, project):  # AT-254
    u = make_user()
    a = actor_for(u)
    aid = area(u, project, "원료 이원화")
    with pytest.raises(ValidationFailedError) as e:
        svc().create_ticket(a, {"title": "SiO2", "assignee_id": str(u.id)}, meta())
    assert "work_area_id" in e.value.fields
    with pytest.raises(ValidationFailedError) as e:
        svc().create_ticket(a, {"work_area_id": aid, "title": "SiO2"}, meta())
    assert "assignee_id" in e.value.fields
    key = svc().create_ticket(a, {"work_area_id": aid, "title": "SiO2", "assignee_id": str(u.id)}, meta())["key"]
    t = svc().get_ticket(a, key)
    assert t["work_area"]["name"] == "원료 이원화" and t["assignee"]["id"] == str(u.id)
    with pytest.raises(ValidationFailedError):
        svc().update_ticket(a, key, {"assignee_id": None}, 0, meta())


def test_only_primary_assignee_completes(make_user, project):  # AT-255
    from apps.tickets.models import Ticket

    reporter, primary, manager = make_user(), make_user(), make_user(admin=True)
    key = new_ticket(reporter, project, "NaOH", assignee_id=str(primary.id))["key"]
    for who in (reporter, manager):
        with pytest.raises(PermissionDeniedError):
            svc().update_ticket(actor_for(who), key, {"status": "DONE"}, 0, meta())
    svc().update_ticket(actor_for(reporter), key, {"status": "DOING"}, 0, meta())  # 완료가 아닌 상태는 누구나
    assert svc().get_ticket(actor_for(primary), key)["can"]["complete"] is True
    svc().move_ticket(actor_for(primary), key, "DONE", None, 1, meta())
    with pytest.raises(PermissionDeniedError):
        svc().move_ticket(actor_for(reporter), key, "TODO", None, 2, meta())  # 완료를 푸는 것도 대표 담당자만

    Ticket.objects.filter(project_id=project).update(assignee=None, status="TODO")  # T54 전 티켓
    with pytest.raises(ValidationFailedError) as e:
        svc().update_ticket(actor_for(primary), key, {"status": "DONE"}, 2, meta())
    assert "assignee_id" in e.value.fields


def test_transfer_rules_and_notifications(make_user, project):  # AT-256
    reporter, first, second, other = make_user(), make_user(), make_user(), make_user()
    manager = make_user(admin=True)
    key = new_ticket(reporter, project, "Binder", assignee_id=str(first.id))["key"]
    assert inbox(first) == [("TICKET_ASSIGNED", key)]
    assert inbox(reporter) == []  # 스스로 만든 일에는 알림이 없다
    for who in (reporter, other):
        with pytest.raises(PermissionDeniedError):
            svc().update_ticket(actor_for(who), key, {"assignee_id": str(second.id)}, 0, meta())
    svc().update_ticket(actor_for(first), key, {"assignee_id": str(second.id)}, 0, meta())
    assert inbox(first)[0] == ("TICKET_TRANSFERRED", key) and inbox(second) == [("TICKET_TRANSFERRED", key)]
    svc().update_ticket(actor_for(manager), key, {"assignee_id": str(first.id)}, 1, meta())
    assert [k for k, _ in inbox(first)] == ["TICKET_TRANSFERRED", "TICKET_TRANSFERRED", "TICKET_ASSIGNED"]
    assert [k for k, _ in inbox(second)] == ["TICKET_TRANSFERRED", "TICKET_TRANSFERRED"]


def test_co_assignees_changed_by_reporter_primary_or_manager(make_user, project):  # AT-257
    reporter, primary, helper, other = make_user(), make_user(), make_user(), make_user()
    key = new_ticket(reporter, project, "카본 블랙", assignee_id=str(primary.id))["key"]
    with pytest.raises(PermissionDeniedError):
        svc().update_ticket(actor_for(other), key, {"co_assignee_ids": [str(other.id)]}, 0, meta())
    svc().update_ticket(actor_for(reporter), key, {"co_assignee_ids": [str(helper.id), str(primary.id)]}, 0, meta())
    t = svc().get_ticket(actor_for(helper), key)
    assert [p["id"] for p in t["co_assignees"]] == [str(helper.id)]  # 대표는 공동 담당자 목록에 겹치지 않는다
    assert t["can"] == {"complete": False, "transfer": False, "co_assignees": False}  # 공동 담당자는 완료·이전 권한이 없다
    assert inbox(helper) == [("TICKET_ASSIGNED", key)]
    svc().update_ticket(actor_for(primary), key, {"co_assignee_ids": []}, 1, meta())
    assert svc().get_ticket(actor_for(helper), key)["co_assignees"] == []


def test_tree_order_and_moving_between_work_areas(make_user, project):  # AT-258
    u = make_user()
    a = actor_for(u)
    mix, raw = area(u, project, "배합 실험"), area(u, project, "원료 이원화")
    k1, k2, k3 = (svc().create_ticket(a, {"work_area_id": raw, "title": t, "assignee_id": str(u.id)}, meta())["key"] for t in ("칠산 칼륨", "SiO2", "Binder"))
    svc().place_ticket(a, k3, raw, k1, 0, meta())
    order = lambda: [(t["work_area"]["name"], t["title"]) for t in svc().list_tickets(a, sort="tree")]
    assert order() == [("원료 이원화", "Binder"), ("원료 이원화", "칠산 칼륨"), ("원료 이원화", "SiO2")]
    svc().place_ticket(a, k2, mix, None, 0, meta())
    areas().move_area(a, raw, mix, meta())
    assert order() == [("원료 이원화", "Binder"), ("원료 이원화", "칠산 칼륨"), ("배합 실험", "SiO2")]

    from apps.projects import services as projects

    elsewhere = area(u, projects.create_project(a, projects.ProjectInput("TR2", "다른 곳"), meta()), "다른 업무")
    with pytest.raises(ValidationFailedError):
        svc().place_ticket(a, k1, elsewhere, None, 0, meta())


def test_work_area_delete_only_when_empty_by_creator_or_manager(make_user, project):  # AT-259
    maker, other, manager = make_user(), make_user(), make_user(admin=True)
    full, empty = area(maker, project, "공정 최적화"), area(maker, project, "행정 업무")
    svc().create_ticket(actor_for(maker), {"work_area_id": full, "title": "x", "assignee_id": str(maker.id)}, meta())
    with pytest.raises(PermissionDeniedError):
        areas().delete_area(actor_for(other), empty, meta())
    with pytest.raises(StateConflictError):
        areas().delete_area(actor_for(manager), full, meta())
    areas().rename_area(actor_for(other), empty, "행정", meta())  # 이름은 누구나
    areas().delete_area(actor_for(manager), empty, meta())
    assert [x["name"] for x in areas().list_areas(actor_for(other), str(project))] == ["공정 최적화"]


def test_manager_adds_columns_and_values_are_checked(make_user, project):  # AT-260
    manager, u = make_user(admin=True), make_user()
    with pytest.raises(PermissionDeniedError):
        fields().create_field(actor_for(u), {"name": "시료 수", "kind": "NUMBER"}, meta())
    m = actor_for(manager)
    count = fields().create_field(m, {"name": "시료 수", "kind": "NUMBER"}, meta())["id"]
    grade = fields().create_field(m, {"name": "등급", "kind": "SELECT", "options": ["A", "B"]}, meta())["id"]
    with pytest.raises(ValidationFailedError):
        fields().create_field(m, {"name": "시료 수", "kind": "TEXT"}, meta())
    key = new_ticket(u, project, "출하 검사", custom={count: "12"})["key"]
    a = actor_for(u)
    for bad in ({count: "열둘"}, {grade: "C"}, {"00000000-0000-0000-0000-000000000000": "x"}):
        with pytest.raises(ValidationFailedError):
            svc().update_ticket(a, key, {"custom": bad}, 0, meta())
    svc().update_ticket(a, key, {"custom": {grade: "B", count: ""}}, 0, meta())
    assert svc().get_ticket(a, key)["custom"] == {grade: "B"}
    fields().delete_field(m, grade, meta())
    assert [f["name"] for f in fields().list_fields(a)] == ["시료 수"]
    assert svc().get_ticket(a, key)["custom"] == {grade: "B"}  # 지운 열의 값은 남는다


def test_http_tree_endpoints(api, make_user, project):  # AT-261(서버 부분)
    u = make_user()
    c = api()
    c.login(u.login_name)
    res = c.post("/api/v1/tickets/areas", {"project_id": str(project), "name": "수입 검사"}, key="a1")
    assert res.status_code == 201
    aid = res.json()["data"]["id"]
    made = c.post("/api/v1/tickets", {"work_area_id": aid, "title": "x", "assignee_id": str(u.id)}, key="t1").json()["data"]
    assert c.post(f"/api/v1/tickets/{made['key']}/place", {"work_area_id": aid, "expected_row_version": 0}, key="p1").status_code == 200
    assert c.patch(f"/api/v1/tickets/areas/{aid}", {"name": "수입"}, key="a2").status_code == 204
    assert c.get(f"/api/v1/tickets/areas?project={project}").json()["data"][0]["name"] == "수입"
    assert c.post("/api/v1/tickets/fields", {"name": "x", "kind": "TEXT"}, key="f1").status_code == 403
    assert c.get("/api/v1/tickets/fields").json()["data"] == []
