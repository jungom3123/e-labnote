from uuid import UUID

from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.assets import services as s
from apps.assets.contracts import UploadInput
from apps.core.auth import actor_of, command_meta
from apps.core.errors import DomainError, NotFoundError
from apps.core.http import body, created, ok, query


def _uuid(value, field):
    if value in (None, ""):
        return None
    try:
        return UUID(str(value))
    except ValueError:
        raise DomainError(fields={field: "ID 형식이 올바르지 않습니다."})


@api_view(["GET"])
def assets(request):
    return ok(s.list_assets(actor_of(request), query(request, "collection_id")))


@api_view(["POST"])
def uploads(request):
    d = body(request)
    data = UploadInput(_uuid(d.get("collection_id"), "collection_id"), str(d.get("filename") or ""),
                       d.get("byte_size"), _uuid(d.get("asset_id"), "asset_id"))
    return created(s.begin_upload(actor_of(request), data, command_meta(request)))


@api_view(["PUT"])
def upload_content(request, uid):
    # request.data를 읽지 않고 원시 스트림을 그대로 격리 영역에 쓴다
    s.write_upload_content(actor_of(request), uid, request._request)
    return Response(status=204)


@api_view(["POST"])
def upload_complete(request, uid):
    actor = actor_of(request)
    job = s.complete_upload(actor, uid, command_meta(request))
    return ok({**s.upload_result(actor, uid), "job": {"id": str(job.job_id), "status": job.status}})


def _matching(actor, aid, vid):
    detail = s.get_version(actor, vid)
    if detail["asset_id"] != str(aid):
        raise NotFoundError()
    return detail


@api_view(["GET"])
def version(request, aid, vid):
    return ok(_matching(actor_of(request), aid, vid))


@api_view(["GET"])
def preview(request, aid, vid):
    actor = actor_of(request)
    _matching(actor, aid, vid)
    return s.fetch_asset(actor, vid, "preview")


@api_view(["GET"])
def download(request, aid, vid):
    actor = actor_of(request)
    _matching(actor, aid, vid)
    return s.fetch_asset(actor, vid, "download")


urlpatterns = [
    path("assets", assets),
    path("assets/uploads", uploads),
    path("assets/uploads/<uuid:uid>/content", upload_content),
    path("assets/uploads/<uuid:uid>/complete", upload_complete),
    path("assets/<uuid:aid>/versions/<uuid:vid>", version),
    path("assets/<uuid:aid>/versions/<uuid:vid>/preview", preview),
    path("assets/<uuid:aid>/versions/<uuid:vid>/download", download),
]
