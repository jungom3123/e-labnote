"""간단한 측정 결과 집계 (FR-024, AT-068·AT-069).

집계 단위는 원본 결과(MeasurementResult) 하나다. 같은 origin_key는 같은 원본에서 온 결과라 한 번만 센다.
값이 같아도 다른 결과면 따로 센다. 미측정·한계 밖·무효는 값으로 쓰지 않고(0으로 대체 금지) 개수만 알린다.
단위가 다르면 단위별로 따로 요약하고, 단위·방법·조건이 섞이면 경고한다. AI로 본문에서 값을 추정하지 않는다.
"""
from decimal import Decimal

from apps.authorization.services import authorize
from apps.catalog.experiments import visible
from apps.catalog.models import MeasurementResult
from apps.core.contracts import ActorContext, ResourceRef
from apps.core.errors import ValidationFailedError
from apps.core.validation import get_or_404
from apps.projects.models import Project

MAX_POINTS = 5000


def _fmt(d: Decimal) -> str:
    return format(d.normalize(), "f")


def _project(actor, project_id) -> Project:
    p = get_or_404(Project, project_id, "project_id")
    authorize(actor, "notes.read", ResourceRef("project", p.id))
    return p


def list_metrics(actor: ActorContext, project_id) -> list:
    p = _project(actor, project_id)
    return sorted(set(MeasurementResult.objects.filter(sample__experiment__in=visible(actor), sample__experiment__project=p)
                      .values_list("metric_name", flat=True)))


def aggregate_measurements(actor: ActorContext, query: dict) -> dict:
    p = _project(actor, query.get("project_id"))
    metric = str(query.get("metric_name") or "").strip()
    if not metric:
        raise ValidationFailedError(fields={"metric_name": "측정 항목을 고르세요."})
    qs = (MeasurementResult.objects.filter(sample__experiment__in=visible(actor), sample__experiment__project=p, metric_name=metric)
          .select_related("sample__experiment").order_by("sample__experiment__code", "sample__code", "id"))
    codes = query.get("experiment_codes")
    if isinstance(codes, list) and codes:
        qs = qs.filter(sample__experiment__code__in=[str(c) for c in codes])

    points, excluded, origins = [], {}, set()
    for m in qs[:MAX_POINTS]:
        if m.origin_key:
            if m.origin_key in origins:
                continue  # 같은 원본 결과를 다시 등록한 것
            origins.add(m.origin_key)
        if m.value_status != "MEASURED":
            excluded[m.value_status] = excluded.get(m.value_status, 0) + 1
            continue
        points.append({
            "result_id": str(m.id), "experiment_code": m.sample.experiment.code, "sample_code": m.sample.code,
            "value": m.value_text, "decimal": m.value_decimal, "unit": m.unit, "method": m.method, "conditions": m.conditions,
        })

    summary = []
    for unit in sorted({pt["unit"] for pt in points}):
        values = [pt["decimal"] for pt in points if pt["unit"] == unit and pt["decimal"] is not None]  # 등급·글자 값은 요약에서 뺀다
        if not values:
            continue
        summary.append({"unit": unit, "count": len(values), "min": _fmt(min(values)), "max": _fmt(max(values)),
                        "mean": _fmt(sum(values) / len(values))})
    warnings = []
    if len({pt["unit"] for pt in points}) > 1:
        warnings.append("UNIT_MISMATCH")
    if len({pt["method"] for pt in points}) > 1:
        warnings.append("METHOD_MISMATCH")
    if len({tuple(sorted(pt["conditions"].items())) for pt in points}) > 1:
        warnings.append("CONDITION_MISMATCH")
    for pt in points:
        pt.pop("decimal")
    return {"project_id": str(p.id), "metric_name": metric, "points": points, "summary": summary,
            "excluded": excluded, "warnings": warnings, "truncated": qs.count() > MAX_POINTS}
