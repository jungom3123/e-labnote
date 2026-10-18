from uuid import UUID

from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.core.auth import actor_of, command_meta
from apps.core.errors import DomainError
from apps.projects import services
from apps.projects.contracts import LifecycleInput, ProjectInput


def ok(data=None, status=200):
    return Response({"data": data, "meta": {}}, status=status)


def body(request) -> dict:
    return request.data if isinstance(request.data, dict) else {}


def version(data, name):
    v = data.get(name)
    if not isinstance(v, int) or isinstance(v, bool):
        raise DomainError(f"{name}가 필요합니다.")
    return v


def mutation(r):
    return ok({"resource_id": str(r.resource_id), "version": r.version, "replayed": r.replayed})


def optional_uuid(value, field):
    if value in (None, ""):
        return None
    try:
        return UUID(str(value))
    except ValueError:
        raise DomainError(fields={field: "ID 형식이 올바르지 않습니다."})


@api_view(["GET", "POST"])
def projects(request):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(services.list_projects(actor))
    d = body(request)
    data = ProjectInput(str(d.get("code", "")), str(d.get("name", "")), optional_uuid(d.get("folder_id"), "folder_id"))
    pid = services.create_project(actor, data, command_meta(request))
    return ok({"id": str(pid)}, status=201)


@api_view(["GET", "PATCH", "DELETE"])
def project(request, pid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(services.get_project(actor, pid))
    d = body(request)
    if request.method == "DELETE":
        services.delete_project(actor, pid, command_meta(request, reason=str(d.get("reason") or "") or None))
        return Response(status=204)
    changes = {k: d[k] for k in d if k != "expected_row_version"}
    return mutation(services.update_project(actor, pid, changes, version(d, "expected_row_version"), command_meta(request)))


@api_view(["POST"])
def lifecycle(request, pid):
    d = body(request)
    data = LifecycleInput(str(d.get("target_status", "")), version(d, "expected_version"), str(d.get("reason") or ""))
    return mutation(services.change_project_state(actor_of(request), pid, data, command_meta(request)))


@api_view(["GET", "PUT"])
def members(request, pid):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(services.list_members(actor, pid))
    d = body(request)
    user_ids = d.get("user_ids")
    if not isinstance(user_ids, list):
        raise DomainError(fields={"user_ids": "목록이어야 합니다."})
    return mutation(services.replace_members(actor, pid, user_ids, version(d, "expected_version"), command_meta(request)))


@api_view(["GET", "POST"])
def folders(request):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(services.list_folders(actor))
    d = body(request)
    fid = services.create_folder(actor, str(d.get("name", "")), optional_uuid(d.get("parent_id"), "parent_id"), command_meta(request))
    return ok({"id": str(fid)}, status=201)


@api_view(["PATCH", "DELETE"])
def folder(request, fid):
    actor = actor_of(request)
    if request.method == "DELETE":
        services.delete_folder(actor, fid, command_meta(request))
        return Response(status=204)
    d = body(request)
    services.update_folder(actor, fid, {k: d[k] for k in d if k in ("name", "parent_id", "display_order")}, command_meta(request))
    return Response(status=204)


urlpatterns = [
    path("projects", projects),
    path("projects/<uuid:pid>", project),
    path("projects/<uuid:pid>/lifecycle", lifecycle),
    path("projects/<uuid:pid>/members", members),
    path("folders", folders),
    path("folders/<uuid:fid>", folder),
]
