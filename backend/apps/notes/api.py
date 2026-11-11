from uuid import UUID

from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.core.auth import actor_of, command_meta
from apps.core.errors import DomainError
from apps.core.http import body, ok, version
from apps.core.validation import date_or_none
from apps.notes import services as s
from apps.notes.contracts import DraftCreateInput


def _draft_response(view, status=200, extra=None):
    res = ok({"note_id": str(view.note_id), "draft_version": view.draft_version, "etag": view.etag,
              "draft": view.content, **(extra or {})}, status=status)
    res["ETag"] = view.etag
    res["Cache-Control"] = "private, no-store"
    return res


def _uuid(value, field):
    try:
        return UUID(str(value))
    except ValueError:
        raise DomainError(fields={field: "ID 형식이 올바르지 않습니다."})


@api_view(["GET", "POST"])
def notes(request):
    actor = actor_of(request)
    if request.method == "GET":  # project_id·work_date 쿼리는 없다(A-86) — 보내도 무시
        keys = ("scope", "q", "author_id", "date_from", "date_to")
        return ok({"items": s.list_reports(actor, {k: request.query_params.get(k) for k in keys}), "next_cursor": None})
    d = body(request)
    data = DraftCreateInput(  # project_id는 받지 않는다(보내도 무시)
        work_date=date_or_none(d.get("work_date"), "work_date"),
        template_version_id=_uuid(d["template_version_id"], "template_version_id") if d.get("template_version_id") else None,
    )
    view = s.create_note(actor, data, command_meta(request))
    return _draft_response(view, status=201, extra={"display_number": view.content["display_number"]})


@api_view(["GET"])
def note(request, nid):
    return ok(s.get_note(actor_of(request), nid))


@api_view(["GET", "PATCH"])
def draft(request, nid):
    actor = actor_of(request)
    if request.method == "GET":
        return _draft_response(s.get_draft_view(actor, nid))
    result = s.save_draft(actor, nid, body(request), request.headers.get("If-Match"), command_meta(request))
    return _draft_response(result, extra={"replayed": result.replayed, "warnings": list(result.warnings)})


@api_view(["GET"])
def checkpoints(request, nid):
    return ok(s.list_checkpoints(actor_of(request), nid))


@api_view(["POST"])
def restore_checkpoint(request, nid):
    d = body(request)
    view = s.restore_checkpoint(actor_of(request), nid, _uuid(d.get("checkpoint_id"), "checkpoint_id"),
                                version(d, "expected_version"), command_meta(request))
    return _draft_response(view)


@api_view(["POST"])
def lifecycle(request, nid):
    d = body(request)
    if d.get("action") != "VOID":
        raise DomainError(fields={"action": "현재 지원하는 동작은 초안 폐기(VOID)입니다."})
    s.discard_draft(actor_of(request), nid, command_meta(request, reason=str(d.get("reason") or "")))
    return Response(status=204)


@api_view(["GET"])
def handover(request, pid):
    return ok(s.list_handover(actor_of(request), pid))


@api_view(["GET"])
def handover_reports(request):
    return ok(s.list_handover(actor_of(request), None))


@api_view(["POST"])
def excerpts(request, nid):
    from apps.notes.excerpts import add_excerpt

    view = add_excerpt(actor_of(request), nid, body(request), command_meta(request))
    return _draft_response(view)


@api_view(["DELETE"])
def experiment_link(request, nid, eid):
    from apps.notes.excerpts import remove_experiment

    remove_experiment(actor_of(request), nid, eid, command_meta(request))
    return Response(status=204)


@api_view(["POST"])
def responsibility_transfers(request, uid):
    d = body(request)
    if d.get("object_type") != "note":
        raise DomainError(fields={"object_type": "note만 지원합니다."})
    note_id = _uuid(d.get("object_id"), "object_id")
    from apps.notes.models import Note

    if not Note.objects.filter(id=note_id, responsible_user_id=uid).exists():
        raise DomainError(fields={"object_id": "현재 담당자가 아닌 사용자에게서 인계할 수 없습니다."})
    s.transfer_responsibility(actor_of(request), note_id, _uuid(d.get("to_user_id"), "to_user_id"),
                              command_meta(request, reason=str(d.get("reason") or "")))
    return Response(status=204)


@api_view(["POST"])
def submissions(request, nid):
    from apps.notes.contracts import SubmitInput

    d = body(request)
    data = SubmitInput(version(d, "expected_draft_version"), _uuid(d.get("reviewer_id"), "reviewer_id"),
                       d.get("auth_event_id"), str(d.get("statement_version") or ""))
    rev = s.submit_note(actor_of(request), nid, data, command_meta(request))
    return ok({"revision_id": str(rev.id), "revision_no": rev.version}, status=201)


@api_view(["GET"])
def revisions(request, nid):
    return ok(s.list_revisions(actor_of(request), nid))


@api_view(["GET"])
def revision(request, nid, rid):
    res = ok(s.get_revision(actor_of(request), nid, rid))
    res["Cache-Control"] = "private, no-store"
    return res


@api_view(["POST"])
def amendments(request, nid):
    d = body(request)
    view = s.start_amendment(actor_of(request), nid, _uuid(d.get("base_revision_id"), "base_revision_id"),
                             command_meta(request, reason=str(d.get("reason") or "")))
    return _draft_response(view)


@api_view(["POST"])
def resume_returned(request, nid):
    return _draft_response(s.resume_returned(actor_of(request), nid, command_meta(request)))


@api_view(["POST"])
def attachments(request, nid):
    return _draft_response(s.add_attachment(actor_of(request), nid, body(request), command_meta(request)))


@api_view(["DELETE"])
def attachment(request, nid, aid):
    s.remove_attachment(actor_of(request), nid, aid, command_meta(request))
    return Response(status=204)


@api_view(["POST"])
def clipboard(request):
    from apps.notes.clipboard import clipboard_content

    return ok(clipboard_content(actor_of(request), body(request), command_meta(request)))


@api_view(["POST"])
def copies(request, nid):
    from apps.notes.copies import copy_note

    view = copy_note(actor_of(request), nid, body(request), command_meta(request))
    return Response({"data": {"note_id": str(view.note_id), "draft_version": view.draft_version, "etag": view.etag,
                              "draft": view.content}, "meta": {}}, status=201)


@api_view(["GET"])
def diff(request, nid):
    from apps.notes.diff import compare_revisions

    try:
        left, right = UUID(request.query_params.get("from", "")), UUID(request.query_params.get("to", ""))
    except ValueError:
        raise DomainError(fields={"from": "비교할 두 버전을 선택하세요."})
    result = compare_revisions(actor_of(request), left, right)
    if result["note_id"] != str(nid):
        raise DomainError(fields={"from": "이 노트의 버전이 아닙니다."})
    return ok(result)


urlpatterns = [
    path("notes", notes),
    path("notes/<uuid:nid>", note),
    path("notes/<uuid:nid>/draft", draft),
    path("notes/<uuid:nid>/checkpoints", checkpoints),
    path("notes/<uuid:nid>/restore-checkpoint", restore_checkpoint),
    path("notes/<uuid:nid>/lifecycle", lifecycle),
    path("notes/<uuid:nid>/submissions", submissions),
    path("notes/<uuid:nid>/revisions", revisions),
    path("notes/<uuid:nid>/diff", diff),
    path("notes/<uuid:nid>/revisions/<uuid:rid>", revision),
    path("notes/<uuid:nid>/amendments", amendments),
    path("notes/<uuid:nid>/resume-returned", resume_returned),
    path("notes/<uuid:nid>/attachments", attachments),
    path("notes/<uuid:nid>/excerpts", excerpts),
    path("notes/<uuid:nid>/experiments/<uuid:eid>", experiment_link),
    path("notes/handover", handover_reports),
    path("notes/<uuid:nid>/copies", copies),
    path("notes/clipboard", clipboard),
    path("notes/<uuid:nid>/attachments/<uuid:aid>", attachment),
    path("users/<uuid:uid>/responsibility-transfers", responsibility_transfers),
    path("projects/<uuid:pid>/handover", handover),
]
