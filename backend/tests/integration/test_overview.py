"""T48-m — AT-237: GET /overview (전체 보기 트리). 가시성 규칙은 기존 목록 서비스를 그대로 쓴다."""
import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from tests.conftest import actor_for, meta, new_experiment
from tests.integration.test_submission import complete_draft, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db


def overview(user):
    from apps.search.overview import overview as run

    return run(actor_for(user))


def table(project, name="표", code="T1", position=1):
    from apps.catalog.models import FormulationTable

    return FormulationTable.objects.create(project_id=project, name=name, table_code=code, table_position=position)


def formulation(tbl, code, seq):
    from apps.catalog.models import Formulation

    return Formulation.objects.create(table=tbl, code=code, seq=seq, name=code)


def test_requires_login_and_any_user_gets_data(api, world, make_user):  # noqa: F811
    assert api().get("/api/v1/overview").status_code == 403
    make_user("nobody")
    c = api()
    c.login("nobody")
    res = c.get("/api/v1/overview")
    assert res.status_code == 200
    assert set(res.json()["data"]) == {"projects", "authors", "materials"}  # truncated 없음(O-102)


def test_experiments_hide_other_drafts_and_void(world, make_user):  # noqa: F811
    from apps.catalog import experiments

    other = make_user("other")
    sub = new_experiment(world.writer, world.project, work_date="2026-04-01")
    mine = new_experiment(other, world.project, submit=False, work_date="2026-04-02")
    theirs = new_experiment(world.writer, world.project, submit=False, work_date="2026-04-03")
    void = new_experiment(other, world.project, submit=False, work_date="2026-04-04")
    experiments.discard_experiment(actor_for(other), void, {"reason": "x"}, meta())
    ids = lambda user: [e["id"] for p in overview(user)["projects"] for e in p["experiments"]]  # noqa: E731
    assert ids(other) == [str(mine), str(sub)]  # 실험일 최근 순, 남의 초안·폐기 없음
    assert str(theirs) not in ids(other) and str(void) not in ids(other)
    row = next(e for p in overview(other)["projects"] for e in p["experiments"])
    assert set(row) == {"id", "code", "title", "status", "work_date", "owner"} and row["owner"]["display_name"]


def test_not_capped_at_200(world):  # noqa: F811
    from apps.catalog.models import Experiment

    Experiment.objects.bulk_create(
        [Experiment(project_id=world.project, code=f"X-{n}", title="t", status="SUBMITTED", created_by_id=world.writer.id) for n in range(201)])
    proj = next(p for p in overview(world.reviewer)["projects"] if p["id"] == str(world.project))
    assert len(proj["experiments"]) == 201


def test_reports_group_by_author_and_hide_other_drafts(world):  # noqa: F811
    done = complete_draft(world)
    submit(world, done)
    complete_draft(world)  # 작성자 본인의 새 초안(내 것) — 남에게는 보이지 않는다
    reader = overview(world.reviewer)
    assert [a["id"] for a in reader["authors"]] == [str(world.writer.id)]
    reports = reader["authors"][0]["reports"]
    assert len(reports) == 1 and set(reports[0]) == {"note_id", "display_number", "name", "workflow_state", "has_my_draft"}
    assert reports[0]["note_id"] == str(done.note_id) and reports[0]["has_my_draft"] is False
    mine = overview(world.writer)["authors"][0]["reports"]
    assert len(mine) == 2 and sum(r["has_my_draft"] for r in mine) == 2


def test_tables_formulations_and_materials(world):  # noqa: F811
    from apps.catalog.services import register_material

    t2, t1 = table(world.project, "둘째", "T2", 2), table(world.project, "첫째", "T1", 1)
    formulation(t1, "A-2", 2), formulation(t1, "A-1", 1)
    formulation(t2, "B-1", 1)
    for code in ("M2", "M1"):
        register_material(actor_for(world.admin), {"code": code, "name": "원료" + code}, meta())
    data = overview(world.reviewer)
    proj = next(p for p in data["projects"] if p["id"] == str(world.project))
    assert [t["code"] for t in proj["tables"]] == ["T1", "T2"]
    assert proj["tables"][0]["role"] == "" and [f["code"] for f in proj["tables"][0]["formulations"]] == ["A-1", "A-2"]
    assert set(proj["tables"][0]["formulations"][0]) == {"id", "code"}
    assert [m["code"] for m in data["materials"]] == ["M1", "M2"] and set(data["materials"][0]) == {"id", "code", "name"}
    assert set(proj) == {"id", "code", "name", "status", "experiments", "tables"}


def test_query_count_does_not_grow_with_projects(world):  # noqa: F811
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    def add(n):
        p = create_project(actor_for(world.admin), ProjectInput(f"Q{n}", "q"), meta())
        formulation(table(p, "t", f"Q{n}", 1), f"F{n}", 1)
        new_experiment(world.writer, p, work_date="2026-05-01")

    def count():
        with CaptureQueriesContext(connection) as q:
            overview(world.reviewer)
        return len(q)

    add(0)
    base = count()
    for n in (1, 2, 3):
        add(n)
    assert count() == base
