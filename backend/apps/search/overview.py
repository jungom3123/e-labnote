"""전체 보기 트리(T48-m, A-181). 기존 목록 서비스의 결과를 프로젝트별·작성자별로 묶는다. 가시성 규칙을 새로 쓰지 않는다."""
from apps.core.contracts import ActorContext


def overview(actor: ActorContext) -> dict:
    from apps.catalog.experiments import list_experiments
    from apps.catalog.models import Formulation, FormulationTable
    from apps.catalog.services import list_materials
    from apps.notes.services import list_reports
    from apps.projects.services import list_projects

    exps, tables, formulations = {}, {}, {}
    for e in list_experiments(actor, limit=None):  # 이미 실험일 최근 순
        exps.setdefault(e["project_id"], []).append({k: e[k] for k in ("id", "code", "title", "status", "work_date", "owner")})
    for t in FormulationTable.objects.order_by("table_position", "name"):  # imports/table.py의 _tables()와 같은 순서
        tables.setdefault(str(t.project_id), []).append(
            {"id": str(t.id), "code": t.table_code, "name": t.name, "role": t.table_role, "formulations": formulations.setdefault(t.id, [])})
    for table_id, fid, code in Formulation.objects.filter(table__isnull=False).order_by("seq").values_list("table_id", "id", "code"):
        formulations[table_id].append({"id": str(fid), "code": code})
    authors = {}
    for r in list_reports(actor, {"scope": "all"}, limit=None):  # 보고서 목록과 같은 순서
        a = authors.setdefault(r["author"]["id"], {"id": r["author"]["id"], "display_name": r["author"]["display_name"], "reports": []})
        a["reports"].append({k: r[k] for k in ("note_id", "display_number", "name", "workflow_state", "has_my_draft")})
    return {
        "projects": [{"id": p["id"], "code": p["code"], "name": p["name"], "status": p["status"],
                      "experiments": exps.get(p["id"], []), "tables": tables.get(p["id"], [])} for p in list_projects(actor)],
        "authors": sorted(authors.values(), key=lambda a: a["display_name"]),
        "materials": [{k: m[k] for k in ("id", "code", "name")} for m in list_materials(actor)],
    }

