from django.urls import path
from rest_framework.decorators import api_view

from apps.catalog import services as s
from apps.core.auth import actor_of, command_meta
from apps.core.http import body, created, mutation, ok, query, version
from apps.imports import table


def _list_or_create(lister, param, creator):
    """GET ?param= 목록 / POST 등록 형태의 공통 뷰."""

    @api_view(["GET", "POST"])
    def view(request):
        actor = actor_of(request)
        if request.method == "GET":
            return ok(lister(actor, query(request, param)) if param else lister(actor))
        return created(creator(actor, body(request), command_meta(request)))

    return view


@api_view(["GET", "PATCH"])
def experiment(request, eid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.get_experiment(actor, eid))
    d = body(request)
    return mutation(s.update_experiment(actor, eid, d.get("title"), version(d, "expected_row_version"), command_meta(request)))


@api_view(["POST"])
def issue_formulation(request, pid):
    actor = actor_of(request)
    return ok(table.issue_formulation(actor, pid, body(request), command_meta(request)), status=201)  # 기본 표(별칭)


@api_view(["GET", "POST"])
def materials(request):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.list_materials(actor, request.query_params.get("collection_id") or None, request.query_params.get("q")))
    return created(s.register_material(actor, body(request), command_meta(request)))


@api_view(["GET", "POST"])
def formulation_versions(request, fid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.list_formulation_versions(actor, fid))
    v = s.create_formulation_version(actor, fid, body(request), command_meta(request))
    return ok({"id": str(v.id), "version_no": v.version}, status=201)


@api_view(["POST"])
def document_versions(request, did):
    return created(s.add_document_version(actor_of(request), did, body(request), command_meta(request)))


@api_view(["GET"])
def lot_trace(request, lid):
    return ok(s.trace_lot(actor_of(request), lid))


def _create_only(creator):
    @api_view(["POST"])
    def view(request):
        return created(creator(actor_of(request), body(request), command_meta(request)))

    return view


urlpatterns = [
    path("collections", _list_or_create(s.list_collections, None, s.create_collection)),
    path("experiments", _list_or_create(s.list_experiments, "project_id", s.register_experiment)),
    path("experiments/<uuid:eid>", experiment),
    path("materials", materials),
    path("material-lots", _list_or_create(s.list_lots, "material_id", s.register_lot)),
    path("material-lots/<uuid:lid>/trace", lot_trace),
    path("formulations", _list_or_create(s.list_formulations, "collection_id", s.register_formulation)),
    path("formulations/<uuid:fid>/versions", formulation_versions),
    path("projects/<uuid:pid>/formulation-numbers", issue_formulation),
    path("source-documents", _list_or_create(s.list_documents, "collection_id", s.register_document)),
    path("source-documents/<uuid:did>/versions", document_versions),
    path("samples", _list_or_create(s.list_samples, "experiment_id", s.register_sample)),
    # 수행·측정 조회는 시료 목록(samples)과 로트 추적(trace)에 포함된다
    path("executions", _create_only(s.record_execution)),
    path("measurement-results", _create_only(s.record_measurement)),
]
