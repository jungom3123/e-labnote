"""T55 티켓 화면 정리 (A-225·A-226): 우선순위 `-`(NONE)와 한 번에 저장(세부 업무 포함)."""
import pytest

from apps.core.errors import ValidationFailedError
from tests.conftest import actor_for, meta, new_ticket


def svc():
    from apps.tickets import services

    return services


@pytest.fixture
def project(make_user):
    from apps.projects import services as projects

    return projects.create_project(actor_for(make_user()), projects.ProjectInput("UX1", "화면 시험"), meta())


def test_priority_defaults_to_none_and_sorts_last(make_user, project):
    u = make_user()
    a = actor_for(u)
    plain = new_ticket(u, project, "기본")["key"]
    assert svc().get_ticket(a, plain)["priority"] == "NONE"
    new_ticket(u, project, "낮음", priority="LOW")
    assert [t["title"] for t in svc().list_tickets(a, project_id=str(project), sort="priority")] == ["낮음", "기본"]
    svc().update_ticket(a, plain, {"priority": "HIGH"}, 0, meta())
    svc().update_ticket(a, plain, {"priority": "NONE"}, 1, meta())  # 다시 선택 안 함으로
    assert svc().get_ticket(a, plain)["priority"] == "NONE"


def test_one_save_changes_title_and_work_area_together(make_user, project):
    from apps.tickets import areas

    u = make_user()
    a = actor_for(u)
    key = new_ticket(u, project, "옛 제목")["key"]
    other = areas.create_area(a, {"project_id": str(project), "name": "다른 업무"}, meta())["id"]
    svc().update_ticket(a, key, {"title": "새 제목", "work_area_id": other, "priority": "HIGH"}, 0, meta())
    t = svc().get_ticket(a, key)
    assert (t["title"], t["work_area"]["id"], t["priority"], t["row_version"]) == ("새 제목", other, "HIGH", 1)
    assert [x["key"] for x in svc().list_tickets(a, project_id=str(project), sort="tree")][-1] == key  # 옮긴 업무의 끝


def test_work_area_must_be_in_same_project(make_user, project):
    from apps.projects import services as projects
    from apps.tickets import areas

    u = make_user()
    a = actor_for(u)
    key = new_ticket(u, project)["key"]
    elsewhere = projects.create_project(a, projects.ProjectInput("UX2", "다른 곳"), meta())
    foreign = areas.create_area(a, {"project_id": str(elsewhere), "name": "남의 업무"}, meta())["id"]
    with pytest.raises(ValidationFailedError) as e:
        svc().update_ticket(a, key, {"work_area_id": foreign}, 0, meta())
    assert "work_area_id" in e.value.fields
