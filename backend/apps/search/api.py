from uuid import UUID

from django.urls import path
from rest_framework.decorators import api_view

from apps.core.auth import actor_of
from apps.core.errors import DomainError
from apps.core.http import ok
from apps.core.validation import date_or_none
from apps.search.contracts import SearchQuery
from apps.search.overview import overview
from apps.search.services import search_records, suggest


def _uuid(params, name):
    v = params.get(name)
    if not v:
        return None
    try:
        return UUID(v)
    except ValueError:
        raise DomainError(fields={name: "ID 형식이 올바르지 않아요."})


@api_view(["GET"])
def search(request):
    p = request.query_params
    query = SearchQuery(
        q=p.get("q", ""), project_id=_uuid(p, "project_id"), author_id=_uuid(p, "author_id"), state=p.get("state") or None,
        kind=p.get("kind") or None, work_date_from=date_or_none(p.get("work_date_from"), "work_date_from"),
        work_date_to=date_or_none(p.get("work_date_to"), "work_date_to"), include_history=p.get("include_history") == "1",
        cursor=p.get("cursor"), limit=int(p.get("limit", 50)) if p.get("limit", "50").isdigit() else 50,
    )
    page = search_records(actor_of(request), query)
    res = ok({"items": page.items, "next_cursor": page.next_cursor, "total": page.total})
    res["Cache-Control"] = "private, no-store"
    return res


@api_view(["GET"])
def search_suggest(request):
    return ok(suggest(actor_of(request), request.query_params.get("q", "")))


@api_view(["GET"])
def overview_view(request):
    return ok(overview(actor_of(request)))


urlpatterns = [path("search", search), path("search/suggest", search_suggest), path("overview", overview_view)]
