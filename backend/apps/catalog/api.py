from django.urls import path
from rest_framework.decorators import api_view

from apps.catalog import experiments as x
from apps.catalog import results
from apps.catalog import services as s
from apps.catalog.models import Experiment
from apps.core.auth import actor_of, command_meta
from apps.core.errors import DomainError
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


def _list_only(lister):
    @api_view(["GET"])
    def view(request):
        return ok(lister(actor_of(request)))

    return view


def _expected(request) -> int:
    d = body(request)
    return version(d, "expected_row_version")


@api_view(["GET", "POST"])
def experiments(request):
    actor = actor_of(request)
    if request.method == "GET":
        p = request.query_params
        return ok(x.list_experiments(actor, p.get("project_id") or None, p.get("q"), p.get("mine") == "1"))
    eid = x.register_experiment(actor, body(request), command_meta(request))
    return ok({"id": str(eid), "code": Experiment.objects.get(id=eid).code}, status=201)


@api_view(["GET", "PATCH"])
def experiment(request, eid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(x.get_experiment(actor, eid))
    d = body(request)
    return mutation(x.update_experiment(actor, eid, d, version(d, "expected_row_version"), command_meta(request)))


@api_view(["POST"])
def experiment_submit(request, eid):
    return ok(x.submit_experiment(actor_of(request), eid, _expected(request), command_meta(request)))


@api_view(["POST"])
def experiment_discard(request, eid):
    r = x.discard_experiment(actor_of(request), eid, body(request), command_meta(request))
    return ok({"id": str(r.resource_id), "status": "VOID", "row_version": r.version})


@api_view(["PUT"])
def experiment_slots(request, eid):
    return ok(x.put_slots(actor_of(request), eid, body(request), _expected(request), command_meta(request)))


@api_view(["POST"])
def experiment_load_from(request, eid):
    return ok(x.load_from(actor_of(request), eid, body(request).get("source_id"), _expected(request), command_meta(request)))


@api_view(["PUT"])
def experiment_result_columns(request, eid):
    return ok(results.put_columns(actor_of(request), eid, body(request), _expected(request), command_meta(request)))


@api_view(["POST"])
def experiment_results(request, eid):
    return ok(results.save_cells(actor_of(request), eid, body(request), _expected(request), command_meta(request)))


@api_view(["POST"])
def experiment_links(request, eid):
    return ok(x.link_formulations(actor_of(request), eid, body(request), _expected(request), command_meta(request)))


@api_view(["PUT"])
def experiment_formulations(request, eid):
    return ok(x.select_formulations(actor_of(request), eid, body(request), _expected(request), command_meta(request)))


@api_view(["DELETE"])
def experiment_run(request, eid, rid):
    raw = request.query_params.get("expected_row_version", "")
    if not raw.lstrip("-").isdigit():
        raise DomainError("expected_row_version가 필요해요.")
    return ok(x.delete_run(actor_of(request), eid, rid, int(raw), command_meta(request)))


@api_view(["POST"])
def attachment_uploads(request, eid):
    return created(x.begin_attachment_upload(actor_of(request), eid, body(request), command_meta(request)))


@api_view(["POST"])
def attachments(request, eid):
    return ok(x.add_attachment(actor_of(request), eid, body(request), command_meta(request)))


@api_view(["DELETE"])
def attachment(request, eid, aid):
    return ok(x.remove_attachment(actor_of(request), eid, aid, command_meta(request)))


@api_view(["GET"])
def project_formulations(request, pid):
    p = request.query_params
    return ok(x.list_project_formulations(actor_of(request), pid, p.get("q"), p.get("table_id") or None))


@api_view(["POST"])
def issue_formulation(request, pid):
    actor = actor_of(request)
    return ok(table.issue_formulation(actor, pid, body(request), command_meta(request)), status=201)  # 기본 표(별칭)


@api_view(["GET", "POST"])
def materials(request):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(s.list_materials(actor, request.query_params.get("q")))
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
    path("experiments", experiments),
    path("experiments/<uuid:eid>", experiment),
    path("experiments/<uuid:eid>/submit", experiment_submit),
    path("experiments/<uuid:eid>/discard", experiment_discard),
    path("experiments/<uuid:eid>/slots", experiment_slots),
    path("experiments/<uuid:eid>/load-from", experiment_load_from),
    path("experiments/<uuid:eid>/formulation-links", experiment_links),
    path("experiments/<uuid:eid>/formulations", experiment_formulations),
    path("experiments/<uuid:eid>/result-columns", experiment_result_columns),
    path("experiments/<uuid:eid>/results", experiment_results),
    path("experiments/<uuid:eid>/runs/<uuid:rid>", experiment_run),
    path("experiments/<uuid:eid>/attachment-uploads", attachment_uploads),
    path("experiments/<uuid:eid>/attachments", attachments),
    path("experiments/<uuid:eid>/attachments/<uuid:aid>", attachment),
    path("projects/<uuid:pid>/formulations", project_formulations),
    path("materials", materials),
    path("material-lots", _list_or_create(s.list_lots, "material_id", s.register_lot)),
    path("material-lots/<uuid:lid>/trace", lot_trace),
    path("formulations", _list_only(s.list_formulations)),
    path("formulations/<uuid:fid>/versions", formulation_versions),
    path("projects/<uuid:pid>/formulation-numbers", issue_formulation),
    path("source-documents", _list_or_create(s.list_documents, None, s.register_document)),
    path("source-documents/<uuid:did>/versions", document_versions),
    path("samples", _list_or_create(s.list_samples, "experiment_id", s.register_sample)),
    # 수행·측정 조회는 시료 목록(samples)과 로트 추적(trace)에 포함된다
    path("executions", _create_only(s.record_execution)),
    path("measurement-results", _create_only(s.record_measurement)),
]
