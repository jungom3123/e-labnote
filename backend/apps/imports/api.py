from django.urls import path
from rest_framework.decorators import api_view

from apps.catalog import numbering
from apps.core.auth import actor_of, command_meta
from apps.core.http import body, ok
from apps.imports import extraction_insert, insert, table


@api_view(["GET"])
def formulation_table(request, pid):
    return ok(table.get_table(actor_of(request), pid))


@api_view(["POST"])
def paste_preview(request, pid):
    return ok(table.preview_paste(actor_of(request), pid, body(request)))


@api_view(["POST"])
def paste_commit(request, pid):
    return ok(table.commit_paste(actor_of(request), pid, body(request), command_meta(request)), status=201)


@api_view(["POST"])
def columns(request, pid):
    return ok(table.add_column(actor_of(request), pid, body(request), command_meta(request)), status=201)


@api_view(["PUT"])
def unit(request, pid):
    return ok(table.set_unit(actor_of(request), pid, body(request), command_meta(request)))


@api_view(["POST"])
def rows(request, pid):
    """행 (+): 형식에 맞는 다음 배합번호를 발급해 빈 행을 만든다(T22)."""
    return ok(numbering.issue_formulation(actor_of(request), pid, body(request), command_meta(request)), status=201)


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
