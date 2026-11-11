"""실험 결과 표 (T31, A-50·A-64·A-79~A-81 / 명세 docs/design/t31-experiment-results-spec.md).

행 = 차시, 열 = 측정 템플릿 버전의 항목 + 실험이 더 넣은 항목, 셀 = 차시의 표용 시료(`R{run_no}`)가 가진 `MeasurementResult` 한 행.
빈칸 = 행 없음. 입력 원문은 `value_text`에 그대로 두고 `interpret`가 상태·숫자만 정한다. 권한은 T30 `readable`/`writable` 그대로.
"""
import re
import unicodedata
from decimal import Decimal, InvalidOperation

from django.db.models import Max

from apps.catalog.experiments import _bump, _clip, _ev, _lock, get_experiment, writable
from apps.catalog.models import Experiment, MeasurementResult, Sample
from apps.core.contracts import ActorContext, CommandMeta
from apps.core.errors import NotFoundError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import uuid_of
from apps.measurements.models import MeasurementItem, MeasurementTemplateVersion

MAX_COLUMNS, MAX_CELLS, MAX_VALUE = 40, 200, 50  # shortcut: 40열 고정, 더 필요하면 가로 스크롤·고정 열
_LIMIT = re.compile(r"(<=|≤|≦|<|>=|≥|≧|>)\s*(.+)")


def is_table_sample(sample: Sample) -> bool:
    return sample.is_table


def _table_code(e: Experiment, run_no: int) -> str:
    """표용 시료 코드: R{n}, 차지됐으면 R{n}-T, R{n}-T2 … 첫 빈 코드(옛 시료와 UNIQUE(실험, 코드)가 부딪히지 않게)."""
    taken = set(Sample.objects.filter(experiment_id=e.id).values_list("code", flat=True))
    return next(c for c in (f"R{run_no}", f"R{run_no}-T", *(f"R{run_no}-T{k}" for k in range(2, 1000))) if c not in taken)


def _num(raw: str):
    """유한한 수(소수 10자리로 반올림)면 Decimal, 아니면 None. 밑줄(1_000)은 글자로 본다. 10^17 이상은 DB 열(30자리)에 안 들어가 422."""
    if "_" in raw:
        return None
    try:
        d = Decimal(raw.strip())
    except InvalidOperation:
        return None
    if not d.is_finite():
        return None
    if abs(d) >= 10**17:
        raise ValidationFailedError(fields={"value": "숫자가 너무 큽니다."})
    return d.quantize(Decimal("1e-10"))


def interpret(kind: str, grade_options: list, raw: str) -> tuple:
    """(value_status, value_decimal). 비교용으로만 NFKC(전각 `＜`·`１０` → 반각), 저장 원문은 호출자가 그대로 둔다."""
    if kind != "NUMBER":
        return "MEASURED", None  # 등급·글자: 선택지는 화면 제안일 뿐
    s = unicodedata.normalize("NFKC", raw).strip()
    if (d := _num(s)) is not None:
        return "MEASURED", d
    m = _LIMIT.fullmatch(s)
    if m and (d := _num(m[2])) is not None:
        return ("BELOW_LIMIT" if m[1][0] in "<≤≦" else "ABOVE_LIMIT"), d
    return "NOT_MEASURED", None


def _table_results(e: Experiment, **flt) -> list:
    return list(MeasurementResult.objects.filter(sample__execution__experiment_id=e.id, sample__is_table=True, **flt).select_related("sample"))


def has_table_samples(e: Experiment) -> bool:
    return Sample.objects.filter(execution__experiment_id=e.id, is_table=True).exists()


def _column_ids(e: Experiment) -> list:
    tv = e.measurement_template_version
    return list(dict.fromkeys([*(tv.item_ids if tv else []), *e.extra_item_ids]))


def _items(ids) -> dict:
    return {str(i.id): i for i in MeasurementItem.objects.filter(id__in=ids)}


def _name(i) -> str:
    return f"{i.name} ({i.unit or '단위 없음'})"


def result_table(e: Experiment) -> dict:
    tv = e.measurement_template_version
    tids = set(tv.item_ids) if tv else set()
    items = _items(_column_ids(e))
    template = None
    if tv:
        t = tv.template
        template = {"template_id": str(t.id), "name": t.name, "version_id": str(tv.id), "version_no": tv.version_no,
                    "latest_version_no": t.versions.aggregate(m=Max("version_no"))["m"], "active": t.active}
    columns = []
    for i in _column_ids(e):
        it = items.get(i)  # 마스터에 없는 ID도 숨기지 않는다(T28 9장)
        columns.append({"item_id": i, "name": it.name if it else "(삭제된 항목)", "unit": it.unit if it else "",
                        "kind": it.kind if it else "TEXT", "grade_options": it.grade_options if it else [],
                        "active": it.active if it else False, "source": "TEMPLATE" if i in tids else "EXTRA"})
    cells = {}  # shortcut: 보기 하나에 셀 전부, 차시 100개를 넘으면 결과 표를 따로 조회
    for m in _table_results(e):
        cells.setdefault(str(m.sample.execution_id), {})[str(m.item_id)] = {"value": m.value_text, "status": m.value_status}
    return {"template": template, "columns": columns, "cells": cells}


# ---- 열 ----

def carry_columns(src: Experiment) -> tuple:
    """불러오기·복사할 열 -> (템플릿 버전 ID, 추가 항목 ID, 빠진 이름들). 사용 중지된 템플릿·추가 항목은 가져오지 않는다."""
    tv, dropped, extra = src.measurement_template_version, [], []
    if tv and not tv.template.active:
        dropped.append(f"{tv.template.name} v{tv.version_no}")
        tv = None
    off = {str(i.id): i for i in MeasurementItem.objects.filter(id__in=src.extra_item_ids, active=False)}
    for i in src.extra_item_ids:
        (dropped.append(off[i].name) if i in off else extra.append(i))
    return tv and tv.id, extra, dropped


def put_columns(actor: ActorContext, experiment_id, data: dict, expected: int, meta: CommandMeta):
    e = writable(actor, experiment_id)
    missing = {k: "필수입니다." for k in ("template_version_id", "extra_item_ids") if k not in data}
    if missing:
        raise ValidationFailedError(fields=missing)
    if isinstance(data["extra_item_ids"], list) and len(data["extra_item_ids"]) > MAX_COLUMNS:  # 파싱·조회 전에 개수부터
        raise ValidationFailedError(fields={"columns": f"결과 열은 {MAX_COLUMNS}개까지입니다."})
    tv = None
    if data["template_version_id"] is not None:
        tv = MeasurementTemplateVersion.objects.select_related("template").filter(id=uuid_of(data["template_version_id"], "template_version_id")).first()
        if tv is None:
            raise NotFoundError()
        if tv.id != e.measurement_template_version_id and not tv.template.active:
            raise ValidationFailedError(fields={"template_version_id": "사용 중지된 측정 템플릿입니다."})
    raw = data["extra_item_ids"]
    if not isinstance(raw, list):
        raise ValidationFailedError(fields={"extra_item_ids": "목록이어야 합니다."})
    extra = [str(uuid_of(v, "extra_item_ids")) for v in raw]
    if len(set(extra)) != len(extra):
        raise ValidationFailedError(fields={"extra_item_ids": "같은 항목이 두 번 들어 있습니다."})
    found = _items(extra)
    if len(found) != len(extra):
        raise ValidationFailedError(fields={"extra_item_ids": "존재하지 않는 항목이 있습니다."})
    if any(not found[i].active for i in extra if i not in e.extra_item_ids):  # 이미 든 것은 유지
        raise ValidationFailedError(fields={"extra_item_ids": "사용 중지된 항목은 넣을 수 없습니다."})
    tids = tv.item_ids if tv else []
    extra = [i for i in extra if i not in tids]  # 템플릿과 겹치는 항목은 뺀다
    if len(tids) + len(extra) > MAX_COLUMNS:
        raise ValidationFailedError(fields={"columns": f"결과 열은 {MAX_COLUMNS}개까지입니다."})

    def label(t, n):
        return f"{t.template.name} v{t.version_no} +{n}" if t else f"- +{n}"

    def apply():
        locked = _lock(e, expected)
        if locked.measurement_template_version_id == (tv and tv.id) and locked.extra_item_ids == extra:
            return e.id, locked.row_version
        old, new = _column_ids(locked), [*tids, *extra]
        gone = [i for i in old if i not in new]
        used = {str(m.item_id) for m in _table_results(locked, item_id__in=gone)} if gone else set()
        if used:
            items = _items(old)
            raise ValidationFailedError(fields={"columns": "값이 들어 있는 열은 뺄 수 없습니다: " + ", ".join(_name(items[i]) for i in old if i in used)})
        before = label(locked.measurement_template_version, len(locked.extra_item_ids))
        locked.measurement_template_version, locked.extra_item_ids = tv, extra
        locked.save(update_fields=["measurement_template_version", "extra_item_ids"])
        _ev(actor, "experiment.result_columns_changed", e, meta, before, label(tv, len(extra)))
        return e.id, _bump(locked)

    run_once(actor, "experiments.result_columns", str(e.id), meta, {"v": expected, "t": str(tv and tv.id), "x": extra}, apply)
    return get_experiment(actor, e.id)


# ---- 셀 ----

def save_cells(actor: ActorContext, experiment_id, data: dict, expected: int, meta: CommandMeta):
    e = writable(actor, experiment_id)
    raw = data.get("cells")
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_CELLS:
        raise ValidationFailedError(fields={"cells": f"1~{MAX_CELLS}개를 보내세요."})
    runs = {str(r.id): r for r in e.executions.all()}
    items = _items(_column_ids(e))
    cells, seen = [], set()
    for n, c in enumerate(raw):
        c = c if isinstance(c, dict) else {}
        rid, iid = str(uuid_of(c.get("run_id"), f"cells.{n}")), str(uuid_of(c.get("item_id"), f"cells.{n}"))
        if rid not in runs:
            raise NotFoundError()
        if iid not in items:
            raise ValidationFailedError(fields={f"cells.{n}": "이 실험의 결과 열이 아닙니다."})
        v = c.get("value")
        if v is not None and not isinstance(v, str):
            raise ValidationFailedError(fields={f"cells.{n}": "글자로 입력하세요."})
        v = (v or "").strip() or None  # 빈칸 = 행 없음
        if v and len(v) > MAX_VALUE:
            raise ValidationFailedError(fields={f"cells.{n}": f"{MAX_VALUE}자 이내로 입력하세요."})
        if (rid, iid) in seen:
            raise ValidationFailedError(fields={"cells": "같은 칸이 두 번 들어 있습니다."})
        seen.add((rid, iid))
        try:
            parsed = interpret(items[iid].kind, items[iid].grade_options, v) if v else (None, None)
        except ValidationFailedError as err:
            raise ValidationFailedError(fields={f"cells.{n}": err.fields["value"]})
        cells.append((rid, iid, v, *parsed))

    def apply():
        locked = _lock(e, expected)
        before, after = [], []
        for rid, iid, v, status, dec in cells:
            run, item = runs[rid], items[iid]
            sample = Sample.objects.filter(execution_id=run.id, is_table=True).first()
            row = sample and sample.measurements.filter(item_id=item.id).first()
            old = row.value_text if row else None
            if old == v:
                continue
            tag = f"{e.code}#{run.run_no} {item.name}:"
            before.append(tag + (old or "-"))
            after.append(tag + (v or "-"))
            if v is None:
                row.delete()
                if not sample.measurements.exists():  # 값이 모두 비면 표용 시료도 지운다(시료 있음 = 결과 있음)
                    sample.delete()
                continue
            sample = sample or Sample.objects.create(experiment=locked, execution=run, code=_table_code(locked, run.run_no), is_table=True)
            vals = dict(metric_name=item.name, unit=item.unit, value_text=v, value_decimal=dec, value_status=status)
            if row:  # 표용 시료에는 (시료, 항목)당 행이 하나뿐이다(옛 끝점 차단 + 이 코드 경로만 쓴다)
                for k, val in vals.items():
                    setattr(row, k, val)
                row.save(update_fields=list(vals))
            else:
                MeasurementResult.objects.create(sample=sample, item=item, **vals)
        if not after:
            return e.id, locked.row_version
        _ev(actor, "experiment.results_changed", e, meta, _clip(before), _clip(after))
        return e.id, _bump(locked)

    run_once(actor, "experiments.results", str(e.id), meta, {"v": expected, "c": [list(c[:3]) for c in cells]}, apply)
    return get_experiment(actor, e.id)
