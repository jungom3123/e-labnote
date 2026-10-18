from uuid import UUID

from django.urls import path
from rest_framework.decorators import api_view

from apps.core.auth import actor_of, command_meta
from apps.core.errors import DomainError
from apps.core.http import body, ok
from apps.exports import services as s
from apps.exports.contracts import ExportInput


@api_view(["POST"])
def exports(request):
    d = body(request)
    try:
        scope_id = UUID(str(d.get("scope_id")))
    except ValueError:
        raise DomainError(fields={"scope_id": "내보낼 대상을 선택하세요."})
    data = ExportInput(str(d.get("scope_type") or ""), scope_id, bool(d.get("include_attachments")),
                       bool(d.get("include_history")), str(d.get("mode") or "GENERAL"))
    job = s.create_export(actor_of(request), data, command_meta(request))
    return ok({"id": str(job.job_id), "status": job.status}, status=201)


@api_view(["GET"])
def export(request, eid):
    return ok(s.get_export(actor_of(request), eid))


@api_view(["GET"])
def download(request, eid):
    return s.download_export(actor_of(request), eid)


urlpatterns = [
    path("exports", exports),
    path("exports/<uuid:eid>", export),
    path("exports/<uuid:eid>/download", download),
]
