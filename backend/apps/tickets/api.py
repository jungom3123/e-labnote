from django.urls import path
from rest_framework.decorators import api_view
from rest_framework.response import Response

from apps.core.auth import actor_of, command_meta
from apps.core.http import body, mutation, ok, version
from apps.tickets import areas as area_services, fields as field_services, services


@api_view(["GET", "POST"])
def tickets(request):
    actor = actor_of(request)
    if request.method == "GET":
        q = request.query_params
        return ok(services.list_tickets(
            actor, project_id=q.get("project"), status=q.get("status"), assignee=q.get("assignee"),
            sort=q.get("sort") or "key", direction=q.get("dir"),
        ))
    return ok(services.create_ticket(actor, body(request), command_meta(request)), status=201)


@api_view(["GET"])
def assignees(request):
    return ok(services.list_assignees(actor_of(request)))


@api_view(["GET", "PATCH", "DELETE"])
def ticket(request, key):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(services.get_ticket(actor, key))
    if request.method == "DELETE":
        services.delete_ticket(actor, key, command_meta(request))
        return Response(status=204)
    d = body(request)
    changes = {k: d[k] for k in d if k != "expected_row_version"}
    return mutation(services.update_ticket(actor, key, changes, version(d, "expected_row_version"), command_meta(request)))


@api_view(["POST"])
def move(request, key):
    d = body(request)
    return mutation(services.move_ticket(actor_of(request), key, str(d.get("status") or ""), d.get("before_key") or None,
                                         version(d, "expected_row_version"), command_meta(request)))


@api_view(["POST"])
def place(request, key):
    d = body(request)
    return mutation(services.place_ticket(actor_of(request), key, d.get("work_area_id"), d.get("before_key") or None,
                                          version(d, "expected_row_version"), command_meta(request)))


@api_view(["GET", "POST"])
def areas(request):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(area_services.list_areas(actor, request.query_params.get("project")))
    return ok(area_services.create_area(actor, body(request), command_meta(request)), status=201)


@api_view(["PATCH", "DELETE"])
def area(request, aid):
    actor = actor_of(request)
    if request.method == "DELETE":
        area_services.delete_area(actor, aid, command_meta(request))
    else:
        area_services.rename_area(actor, aid, body(request).get("name"), command_meta(request))
    return Response(status=204)


@api_view(["POST"])
def area_move(request, aid):
    area_services.move_area(actor_of(request), aid, body(request).get("before_id") or None, command_meta(request))
    return Response(status=204)


@api_view(["GET", "POST"])
def fields(request):
    actor = actor_of(request)
    if request.method == "GET":
        return ok(field_services.list_fields(actor))
    return ok(field_services.create_field(actor, body(request), command_meta(request)), status=201)


@api_view(["PATCH", "DELETE"])
def field(request, fid):
    actor = actor_of(request)
    if request.method == "DELETE":
        field_services.delete_field(actor, fid, command_meta(request))
    else:
        field_services.update_field(actor, fid, body(request), command_meta(request))
    return Response(status=204)


urlpatterns = [
    path("tickets", tickets),
    path("tickets/assignees", assignees),
    path("tickets/areas", areas),
    path("tickets/areas/<uuid:aid>", area),
    path("tickets/areas/<uuid:aid>/move", area_move),
    path("tickets/fields", fields),
    path("tickets/fields/<uuid:fid>", field),
    path("tickets/<str:key>", ticket),
    path("tickets/<str:key>/move", move),
    path("tickets/<str:key>/place", place),
]
