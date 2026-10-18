from django.urls import path
from rest_framework.decorators import api_view

from apps.audit.queries import list_events
from apps.core.auth import actor_of
from apps.core.http import ok


@api_view(["GET"])
def audit_events(request):
    """읽기 전용. 감사기록을 만들거나 고치는 API는 없다."""
    items = list_events(actor_of(request), request.query_params)
    return ok({"items": items, "next_cursor": items[-1]["at"] if len(items) == 100 else None})


urlpatterns = [path("audit-events", audit_events)]
