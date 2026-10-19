from django.urls import path
from rest_framework.decorators import api_view

from apps.analytics import services
from apps.core.auth import actor_of
from apps.core.http import ok, query


@api_view(["GET"])
def metrics(request):
    return ok(services.list_metrics(actor_of(request), query(request, "project_id")))


@api_view(["GET"])
def measurements(request):
    q = request.query_params
    return ok(services.aggregate_measurements(actor_of(request), {
        "project_id": q.get("project_id"), "metric_name": q.get("metric_name"),
        "experiment_codes": [c for c in q.getlist("experiment_code") if c],
    }))


urlpatterns = [
    path("analytics/metrics", metrics),
    path("analytics/measurements", measurements),
]
