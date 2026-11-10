from django.urls import path
from rest_framework.decorators import api_view

from apps.core.auth import actor_of, command_meta
from apps.core.http import body, ok
from apps.imports import extraction_insert, insert, table


# 같은 뷰가 배합표 경로(tid)와 기본 표 별칭 경로(pid)를 모두 받는다. 서비스가 둘 다 target으로 해석한다.
def _target(kw):
    return kw.get("tid") or kw["pid"]


@api_view(["GET", "PATCH"])  # DELETE는 두지 않는다(405)
def formulation_table(request, **kw):
    if request.method == "PATCH":
        return ok(table.update_table(actor_of(request), _target(kw), body(request), command_meta(request)))
    return ok(table.get_table(actor_of(request), _target(kw)))


@api_view(["POST"])
def table_copy(request, tid):
    return ok(table.copy_table(actor_of(request), tid, body(request), command_meta(request)), status=201)


@api_view(["GET", "POST"])
def formulation_tables(request, pid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(table.list_tables(actor, pid))
    return ok(table.create_table(actor, pid, body(request), command_meta(request)), status=201)


@api_view(["POST"])
def paste_preview(request, **kw):
    return ok(table.preview_paste(actor_of(request), _target(kw), body(request)))


@api_view(["POST"])
def paste_commit(request, **kw):
    return ok(table.commit_paste(actor_of(request), _target(kw), body(request), command_meta(request)), status=201)


@api_view(["POST"])
def columns(request, **kw):
    return ok(table.add_column(actor_of(request), _target(kw), body(request), command_meta(request)), status=201)


@api_view(["PUT"])
def unit(request, **kw):
    return ok(table.set_unit(actor_of(request), _target(kw), body(request), command_meta(request)))


@api_view(["POST"])
def rows(request, **kw):
    """빈 행 입력: 번호만 / 값 포함 / 복사 (T22·T29)."""
    return ok(table.issue_formulation(actor_of(request), _target(kw), body(request), command_meta(request)), status=201)


@api_view(["PUT"])
def row(request, fid):
    return ok(table.save_row(actor_of(request), fid, body(request), command_meta(request)))


@api_view(["POST"])
def note_table_insert(request, note_id):
    v = insert.insert_table(actor_of(request), note_id, body(request), command_meta(request))
    return ok({"note_id": str(v.note_id), "draft_version": v.draft_version, "etag": v.etag, "draft": v.content}, status=201)


@api_view(["GET"])
def extraction_preview(request, note_id, vid):
    return ok(extraction_insert.extraction_preview(actor_of(request), note_id, vid))


@api_view(["POST"])
def extraction_inserts(request, note_id):
    v = extraction_insert.insert_extraction(actor_of(request), note_id, body(request), command_meta(request))
    return ok({"note_id": str(v.note_id), "draft_version": v.draft_version, "etag": v.etag, "draft": v.content}, status=201)


urlpatterns = [
    path("projects/<uuid:pid>/formulation-tables", formulation_tables),
    path("formulation-tables/<uuid:tid>", formulation_table),
    path("formulation-tables/<uuid:tid>/copy", table_copy),
    path("formulation-tables/<uuid:tid>/paste-preview", paste_preview),
    path("formulation-tables/<uuid:tid>/pastes", paste_commit),
    path("formulation-tables/<uuid:tid>/columns", columns),
    path("formulation-tables/<uuid:tid>/unit", unit),
    path("formulation-tables/<uuid:tid>/rows", rows),
    # 기본 표 별칭(기존 화면·노트 삽입 호환)
    path("projects/<uuid:pid>/formulation-table", formulation_table),
    path("projects/<uuid:pid>/formulation-table/paste-preview", paste_preview),
    path("projects/<uuid:pid>/formulation-table/pastes", paste_commit),
    path("projects/<uuid:pid>/formulation-table/columns", columns),
    path("projects/<uuid:pid>/formulation-table/unit", unit),
    path("projects/<uuid:pid>/formulation-table/rows", rows),
    path("formulation-table/rows/<uuid:fid>", row),
    path("notes/<uuid:note_id>/table-inserts", note_table_insert),
    path("notes/<uuid:note_id>/extractions/<uuid:vid>", extraction_preview),
    path("notes/<uuid:note_id>/extraction-inserts", extraction_inserts),
]
