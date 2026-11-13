"""측정 결과 비교 표 (T33, A-90~A-94 / 명세 docs/design/t33-result-comparison-spec.md).

행 = 차시(요청한 배합이 어느 칸에든 든 것), 열 = 측정 항목, 셀 = T31 결과 표의 원문. 직접 입력 행·요약 행·CSV·저장한 표.
실험 행은 항상 `experiments.visible(actor)` 안에서만 만든다(남의 초안 값이 어디에도 새지 않게).
"""
import csv
import io
from decimal import Decimal, localcontext
from uuid import UUID

from django.db import transaction
from django.utils import timezone

from apps.analytics.models import SavedComparison
from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.catalog.experiments import visible
from apps.catalog.models import ExecutionFormulation, ExecutionRecord, Formulation, MeasurementResult, code_key
from apps.catalog.results import interpret
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import NotFoundError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import uuid_of
from apps.measurements.models import MeasurementItem

MAX_FORMULATIONS, MAX_ITEMS, MAX_EXCLUDED, MAX_MANUAL, MAX_TEXT, MAX_ROWS = 50, 40, 500, 20, 50, 500  # shortcut: 500행 고정, 넘으면 실험일 범위 조건
MAX_SAVED = 200  # shortcut: 200건 고정, 넘으면 페이지 나누기
EXPORT_REF = ResourceRef("comparison", UUID(int=0))  # 내보내기는 대상 ID가 없다


# ---- 구성 검사 ----

def _ids(data, key, limit, noun, label):
    raw = data.get(key)
    if raw is None:
        raise ValidationFailedError(fields={key: "필수입니다."})
    if not isinstance(raw, list):
        raise ValidationFailedError(fields={key: "목록이어야 합니다."})
    if len(raw) > limit:
        raise ValidationFailedError(fields={key: f"{label}은 {limit}개까지입니다."})
    ids = [str(uuid_of(v, key)) for v in raw]
    if len(set(ids)) != len(ids):
        raise ValidationFailedError(fields={key: f"같은 {noun}이 두 번 들어 있습니다."})
    return ids


def clean(data: dict) -> dict:
    """피벗·CSV·저장이 같이 쓰는 구성 검사. 정규화한 구성을 돌려준다."""
    fids = _ids(data, "formulation_ids", MAX_FORMULATIONS, "배합", "배합")
    iids = _ids(data, "item_ids", MAX_ITEMS, "항목", "항목")
    xids = _ids(data, "excluded_run_ids", MAX_EXCLUDED, "행", "뺀 행")
    if Formulation.objects.filter(id__in=fids).count() != len(fids):
        raise ValidationFailedError(fields={"formulation_ids": "존재하지 않는 배합이 있습니다."})
    items = {str(i.id): i for i in MeasurementItem.objects.filter(id__in=iids)}
    if len(items) != len(iids):
        raise ValidationFailedError(fields={"item_ids": "존재하지 않는 항목이 있습니다."})

    raw = data.get("manual_rows")
    if raw is None:
        raise ValidationFailedError(fields={"manual_rows": "필수입니다."})
    if not isinstance(raw, list):
        raise ValidationFailedError(fields={"manual_rows": "목록이어야 합니다."})
    if len(raw) > MAX_MANUAL:
        raise ValidationFailedError(fields={"manual_rows": f"직접 입력 행은 {MAX_MANUAL}개까지입니다."})
    rows = []
    for n, r in enumerate(raw):
        r = r if isinstance(r, dict) else {}
        label = r.get("label")
        label = label.strip() if isinstance(label, str) else ""
        if not 1 <= len(label) <= MAX_TEXT:
            raise ValidationFailedError(fields={f"manual_rows.{n}.label": f"이름을 1~{MAX_TEXT}자로 입력하세요."})
        raw_cells = r.get("cells", {})
        field = f"manual_rows.{n}.cells"
        if not isinstance(raw_cells, dict):
            raise ValidationFailedError(fields={field: "객체여야 합니다."})
        cells = {}
        for k, v in raw_cells.items():
            try:
                k = str(UUID(str(k)))  # 대문자·하이픈 없는 형식도 정규 꼴로
            except ValueError:
                k = None
            if k not in items:  # UUID 형식이 아닌 키도 같은 문구
                raise ValidationFailedError(fields={field: "표에 없는 항목입니다."})
            if v is not None and not isinstance(v, str):
                raise ValidationFailedError(fields={field: "글자로 입력하세요."})
            v = (v or "").strip()
            if not v:
                continue
            if len(v) > MAX_TEXT:
                raise ValidationFailedError(fields={field: f"{MAX_TEXT}자 이내로 입력하세요."})
            try:
                interpret(items[k].kind, items[k].grade_options, v)
            except ValidationFailedError as err:
                raise ValidationFailedError(fields={field: err.fields["value"]})
            cells[k] = v
        rows.append({"label": label, "cells": cells})
    return {"formulation_ids": fids, "item_ids": iids, "excluded_run_ids": xids, "manual_rows": rows}


# ---- 순수 함수 ----

def _fmt(d: Decimal) -> str:
    return format(d.normalize(), "f")


def _summary(values: list):
    if not values:
        return None
    with localcontext() as c:
        c.prec = 60
        total = sum(values, Decimal(0))
        c.prec = 6  # shortcut: 평균 유효숫자 6자리 고정
        mean = total / len(values)
    return {"count": len(values), "min": _fmt(min(values)), "max": _fmt(max(values)), "mean": _fmt(mean)}


def _safe(text: str, numeric: bool = False) -> str:
    """CSV 수식 주입 방지: 위험한 첫 글자 앞에 '를 붙인다. 숫자 항목의 측정값·요약값은 예외."""
    return "'" + text if text and not numeric and text[0] in "=+-@\t\r" else text


def _col(i: MeasurementItem) -> dict:
    return {"item_id": str(i.id), "name": i.name, "unit": i.unit, "kind": i.kind, "grade_options": i.grade_options, "active": i.active}


def _run_label(r) -> str:
    """`실험번호#번호`. 약어를 품지 않은 옛 실험번호만 `PAM · T260401#3`(A-78·A-82)."""
    e = r.experiment
    base = e.code if code_key(e.code).startswith(code_key(e.project.code) + "-") else f"{e.project.code} · {e.code}"
    return f"{base}#{r.run_no}"


# ---- 피벗 ----

def pivot(actor: ActorContext, d: dict) -> dict:
    authorize(actor, "catalog.read", SYSTEM)
    fids, iids, excluded = d["formulation_ids"], d["item_ids"], set(d["excluded_run_ids"])
    forms = {str(f.id): f for f in Formulation.objects.filter(id__in=fids).select_related("table__project")}
    items = {str(i.id): i for i in MeasurementItem.objects.filter(id__in=iids)}

    runs = list(ExecutionRecord.objects.filter(experiment__in=visible(actor), formulations__formulation_version__formulation_id__in=fids)
                .distinct().select_related("experiment__project"))
    links = {}
    for l in ExecutionFormulation.objects.filter(execution__in=runs).select_related("formulation_version__formulation"):
        links.setdefault(l.execution_id, {})[l.slot_id] = l

    def group(r):
        have = {str(l.formulation_version.formulation_id) for l in links.get(r.id, {}).values()}
        return next((i for i, f in enumerate(fids) if f in have), None)

    runs = [r for r in runs if group(r) is not None]  # 두 조회 사이에 연결이 바뀐 차시는 건너뛴다

    def sort_key(r):
        e = r.experiment
        return (group(r), e.work_date is None, e.work_date or "", e.code, r.run_no)

    runs.sort(key=sort_key)
    mine = [r for r in runs if str(r.id) not in excluded]
    counts = {}
    for r in mine:  # 자르기 전에 센다
        counts[fids[group(r)]] = counts.get(fids[group(r)], 0) + 1
    truncated = len(mine) > MAX_ROWS
    mine = mine[:MAX_ROWS]

    avail, by_run = {}, {}
    for m in MeasurementResult.objects.filter(sample__is_table=True, sample__execution__in=mine).select_related("item", "sample"):
        avail[m.item_id] = m.item
        by_run.setdefault(m.sample.execution_id, {})[str(m.item_id)] = m

    nums = {i: [] for i in iids}  # 열별 요약에 들어갈 숫자
    rows = []
    for r in mine:
        e = r.experiment
        cells = {}
        for i in iids:
            m = by_run.get(r.id, {}).get(i)
            if m:
                cells[i] = {"value": m.value_text, "status": m.value_status}
                if items[i].kind == "NUMBER" and m.value_status == "MEASURED" and m.value_decimal is not None:
                    nums[i].append(m.value_decimal)
        cl = links.get(r.id, {})
        slots = []
        for s in e.slots:
            l = cl.get(s["id"])
            v = l.formulation_version if l else None
            slots.append({"slot_name": s["name"], "formulation_id": v and str(v.formulation_id), "code": v and v.formulation.code, "version_no": v and v.version_no})
        rows.append({
            "run_id": str(r.id), "experiment_id": str(e.id), "experiment_code": e.code, "project_code": e.project.code,
            "run_no": r.run_no, "label": _run_label(r), "work_date": e.work_date.isoformat() if e.work_date else None,
            "experiment_status": e.status, "group_formulation_id": fids[group(r)], "formulations": slots, "cells": cells,
        })

    manual = []
    for mr in d["manual_rows"]:
        cells = {}
        for i, v in mr["cells"].items():
            status, dec = interpret(items[i].kind, items[i].grade_options, v)
            cells[i] = {"value": v, "status": status}
            if items[i].kind == "NUMBER" and status == "MEASURED" and dec is not None:
                nums[i].append(dec)
        manual.append({"label": mr["label"], "cells": cells})

    return {
        "formulations": [{"formulation_id": f, "code": forms[f].code, "project_code": forms[f].table.project.code if forms[f].table_id else "",
                          "table_name": forms[f].table.name if forms[f].table_id else None, "row_count": counts.get(f, 0)} for f in fids],
        "columns": [_col(items[i]) for i in iids],
        "rows": rows,
        "manual_rows": manual,
        "summary": {i: s for i in iids if (s := _summary(nums[i]))},
        "excluded": [{"run_id": str(r.id), "label": _run_label(r)} for r in runs if str(r.id) in excluded],
        "available_items": [_col(i) for i in sorted(avail.values(), key=lambda i: (i.name, i.unit))],
        "truncated": truncated,
    }


# ---- CSV (A-94) ----

def to_csv(p: dict, summary: bool = True) -> bytes:
    out = io.StringIO()
    w = csv.writer(out, lineterminator="\r\n")
    cols = p["columns"]

    def head(c):
        return f"{c['name']} ({c['unit'] or '단위 없음'})" + ("" if c["active"] else " · 사용 중지")

    def cells(row):
        got = row["cells"]
        return [_safe(got[c["item_id"]]["value"], c["kind"] == "NUMBER" and got[c["item_id"]]["status"] == "MEASURED") if c["item_id"] in got else "" for c in cols]

    w.writerow(["배합", "행", "실험일", *(_safe(head(c)) for c in cols)])
    for r in p["rows"]:
        forms = " / ".join(f"{f['code']} v{f['version_no']}" if f["code"] else "—" for f in r["formulations"])
        label = r["label"] + (" (초안)" if r["experiment_status"] == "DRAFT" else "")
        w.writerow([_safe(forms), _safe(label), r["work_date"] or "", *cells(r)])
    for r in p["manual_rows"]:
        w.writerow(["직접 입력", _safe(r["label"]), "", *cells(r)])
    for title, key in (("개수", "count"), ("최소", "min"), ("최대", "max"), ("평균", "mean")) if summary else ():
        w.writerow(["", title, "", *(str(p["summary"].get(c["item_id"], {}).get(key, "")) for c in cols)])
    return out.getvalue().encode("utf-8-sig")


def export_csv(actor: ActorContext, d: dict, meta: CommandMeta, summary: bool = True) -> bytes:
    authorize(actor, "exports.create", SYSTEM)
    p = pivot(actor, d)
    append_event(actor, "comparison.exported", EXPORT_REF, meta,
                 after_ref=f"배합 {len(d['formulation_ids'])} · 항목 {len(d['item_ids'])} · 행 {len(p['rows']) + len(p['manual_rows'])} · 직접 입력 {len(p['manual_rows'])}")
    return to_csv(p, summary)


# ---- 저장한 표 (A-91) ----

def _owner(c) -> dict:
    return {"id": str(c.created_by_id), "display_name": c.created_by.display_name}


def _view(c: SavedComparison) -> dict:
    return {"id": str(c.id), "name": c.name, "owner": _owner(c), "formulation_ids": c.formulation_ids, "item_ids": c.item_ids,
            "excluded_run_ids": c.excluded_run_ids, "manual_rows": c.manual_rows, "row_version": c.row_version,
            "created_at": timezone.localtime(c.created_at).isoformat(), "updated_at": timezone.localtime(c.updated_at).isoformat()}


def _name(data) -> str:
    n = data.get("name")
    n = n.strip() if isinstance(n, str) else ""
    if not 1 <= len(n) <= 100:
        raise ValidationFailedError(fields={"name": "이름을 1~100자로 입력하세요."})
    return n


def _ref(name, d) -> str:
    return f"{name} · 배합 {len(d['formulation_ids'])} · 항목 {len(d['item_ids'])} · 뺀 행 {len(d['excluded_run_ids'])} · 직접 입력 {len(d['manual_rows'])}"[:200]


def _fields(c) -> dict:
    return {k: getattr(c, k) for k in ("formulation_ids", "item_ids", "excluded_run_ids", "manual_rows")}


def _get(cid) -> SavedComparison:
    c = SavedComparison.objects.select_related("created_by").filter(id=uuid_of(cid, "comparison_id")).first()
    if c is None:
        raise NotFoundError()
    return c


def list_comparisons(actor: ActorContext) -> list:
    authorize(actor, "catalog.read", SYSTEM)
    return [{"id": str(c.id), "name": c.name, "owner": _owner(c), "formulation_count": len(c.formulation_ids), "item_count": len(c.item_ids),
             "manual_row_count": len(c.manual_rows), "updated_at": timezone.localtime(c.updated_at).isoformat(), "row_version": c.row_version}
            for c in SavedComparison.objects.select_related("created_by").order_by("-updated_at")[:MAX_SAVED]]


def get_comparison(actor: ActorContext, cid) -> dict:
    authorize(actor, "catalog.read", SYSTEM)
    return _view(_get(cid))


def authorize_owner(actor: ActorContext, cid) -> None:
    """고치기·삭제 권한을 본문 검사보다 먼저 확인한다(404 → 403)."""
    authorize(actor, "measurements.manage", SYSTEM, owner_id=_get(cid).created_by_id)


def create_comparison(actor: ActorContext, data: dict, meta: CommandMeta) -> dict:
    authorize(actor, "measurements.manage", SYSTEM)
    name, d = _name(data), clean(data)

    def apply():
        c = SavedComparison.objects.create(name=name, created_by_id=actor.user_id, **d)
        append_event(actor, "comparison.created", ResourceRef("comparison", c.id), meta, after_ref=_ref(name, d))
        return c.id, 0

    return get_comparison(actor, run_once(actor, "comparisons.create", "-", meta, {"n": name, **d}, apply).resource_id)


def update_comparison(actor: ActorContext, cid, data: dict, expected: int, meta: CommandMeta) -> dict:
    c = _get(cid)
    authorize(actor, "measurements.manage", SYSTEM, owner_id=c.created_by_id)
    name, d = _name(data), clean(data)

    def apply():
        locked = SavedComparison.objects.select_for_update().get(id=c.id)
        if locked.row_version != expected:
            raise StateConflictError()
        if locked.name == name and _fields(locked) == d:
            return c.id, locked.row_version
        before = _ref(locked.name, _fields(locked))
        locked.name = name
        for k, v in d.items():
            setattr(locked, k, v)
        locked.row_version += 1
        locked.save()
        append_event(actor, "comparison.updated", ResourceRef("comparison", c.id), meta, before_ref=before, after_ref=_ref(name, d))
        return c.id, locked.row_version

    run_once(actor, "comparisons.update", str(c.id), meta, {"v": expected, "n": name, **d}, apply)
    return get_comparison(actor, c.id)


def delete_comparison(actor: ActorContext, cid, meta: CommandMeta) -> None:
    c = _get(cid)
    authorize(actor, "measurements.manage", SYSTEM, owner_id=c.created_by_id)
    with transaction.atomic():
        if SavedComparison.objects.filter(id=c.id).delete()[0] == 0:
            raise NotFoundError()
        append_event(actor, "comparison.deleted", ResourceRef("comparison", c.id), meta, before_ref=_ref(c.name, _fields(c)))
