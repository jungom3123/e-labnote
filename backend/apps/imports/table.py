"""프로젝트 배합표: 기존 시트 붙여넣기 이관과 입력 폼 (FR-021, A-18·A-23~A-25, D-17·D-22).

값 규칙(숫자 열만): `-`·빈 칸 = 0, `숫자 (메모)` = 값 + 비고. 글자 열은 받은 그대로 둔다.
행 값은 FormulationVersion(불변)에 고정한다. 열 목록·단위는 표 화면 구성이다.
"""
import hashlib
import re
import uuid
from decimal import Decimal

from django.db import transaction

from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.catalog.models import Collection, Formulation, FormulationComponent, FormulationVersion, code_key
from apps.catalog.numbering import formulation_table, parse, register_legacy_code
from apps.catalog.services import _project_write
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import get_or_404
from apps.imports.models import TablePaste
from apps.projects.models import Project

UNITS = ("%", "g")
KINDS = ("NUMBER", "TEXT")
NUMBER = re.compile(r"^\s*([+-]?\d+(?:\.\d+)?)\s*(?:\((.*)\))?\s*$")
PLAIN_NUMBER = re.compile(r"^\s*[+-]?\d+(?:\.\d+)?\s*$")
ZERO = ("", "-")
MAX_PASTE_BYTES = 1_000_000


# ---- 해석(저장 없음) ----

def _split(text: str) -> list:
    lines = str(text or "").replace("\r\n", "\n").replace("\r", "\n").split("\n")
    rows = [line.split("\t") for line in lines]
    while rows and not any(c.strip() for c in rows[-1]):
        rows.pop()
    return rows


def _number_column(header, body, fmt, project_code, chosen):
    if chosen is not None:
        if not isinstance(chosen, int) or isinstance(chosen, bool) or not 0 <= chosen < len(header):
            raise ValidationFailedError(fields={"number_column": "배합번호 열을 다시 고르세요."})
        return chosen
    if not fmt:
        return 0
    hits = [sum(1 for r in body if i < len(r) and parse(fmt, project_code, r[i])) for i in range(len(header))]
    return max(range(len(header)), key=lambda i: (hits[i], -i)) if any(hits) else 0


def parse_table(text: str, fmt, project_code: str, number_column=None) -> dict:
    """첫 행은 열 이름, 각 행은 배합 하나. 열 이름·순서는 고정하지 않는다."""
    rows = _split(text)
    if len(rows) < 2:
        raise ValidationFailedError(fields={"text": "열 이름 행과 배합 행을 함께 붙여넣으세요."})
    width = max(len(r) for r in rows)
    header = [(rows[0][i].strip() if i < len(rows[0]) else "") or f"열 {i + 1}" for i in range(width)]
    body = [r + [""] * (width - len(r)) for r in rows[1:] if any(c.strip() for c in r)]
    num = _number_column(header, body, fmt, project_code, number_column)

    columns = []
    for i, name in enumerate(header):
        if i == num:
            continue
        filled = [r[i] for r in body if r[i].strip() not in ZERO]
        kind = "NUMBER" if all(NUMBER.match(v) for v in filled) else "TEXT"
        columns.append({"id": f"p{i}", "index": i, "name": name, "kind": kind})

    seen, out = set(), []
    for line, r in enumerate(body, start=2):
        code = r[num].strip()
        cells, remarks = {}, []
        for c in columns:
            raw = r[c["index"]].strip()
            if c["kind"] == "TEXT":
                cells[c["id"]] = raw
            elif raw in ZERO:
                cells[c["id"]] = "0"
            else:
                m = NUMBER.match(raw)
                cells[c["id"]] = m[1]
                if m[2] and m[2].strip():
                    remarks.append(f"{c['name']}: {m[2].strip()}")
        error = ""
        if not code:
            error = "배합번호가 비어 있습니다."
        elif code_key(code) in seen:
            error = "붙여넣기 안에서 겹치는 배합번호입니다."
        seen.add(code_key(code))
        out.append({"line": line, "code": code, "cells": cells, "remark": "; ".join(remarks), "error": error})
    return {
        "number_column": num, "number_column_name": header[num],
        "columns": [{"id": c["id"], "name": c["name"], "kind": c["kind"]} for c in columns],
        "rows": out,
    }


def _mark_existing(preview: dict, table) -> dict:
    existing = set(Formulation.objects.filter(collection=table).values_list("code_key", flat=True)) if table else set()
    for r in preview["rows"]:
        if not r["error"] and code_key(r["code"]) in existing:
            r["error"] = "이미 배합표에 있는 배합번호입니다."
    return preview


def _paste_input(data: dict):
    text = data.get("text")
    if not isinstance(text, str) or not text.strip() or len(text.encode()) > MAX_PASTE_BYTES:
        raise ValidationFailedError(fields={"text": "붙여넣을 표를 확인하세요(1 MB 이내)."})
    return text, data.get("number_column")


def _unit(value) -> str:
    if value not in UNITS:
        raise ValidationFailedError(fields={"unit": "단위는 % 또는 g 중에서 고르세요."})
    return value


def _existing_table(project):
    return Collection.objects.filter(project=project, is_formulation_table=True).first()


def preview_paste(actor: ActorContext, project_id, data: dict) -> dict:
    project = _project_write(actor, project_id)
    text, number_column = _paste_input(data)
    preview = parse_table(text, project.formulation_format, project.code, number_column)
    return _mark_existing(preview, _existing_table(project))


# ---- 등록 ----

def _components(version, columns_by_id, cells, unit):
    for order, (cid, value) in enumerate(cells.items()):
        col = columns_by_id[cid]
        if col["kind"] == "NUMBER":
            FormulationComponent.objects.create(
                formulation_version=version, row_order=order, amount_text=value, amount_decimal=Decimal(value),
                unit=unit, display_text=col["name"][:300],
            )


def _merge_columns(table, parsed_columns) -> dict:
    """붙여넣은 열을 표의 열에 맞춘다(이름·종류가 같으면 같은 열). 붙여넣기 열 ID → 표 열 ID."""
    mapping, used = {}, set()
    for pc in parsed_columns:
        match = next((c for c in table.table_columns
                      if c["name"] == pc["name"] and c["kind"] == pc["kind"] and c["id"] not in used), None)
        if match is None:
            match = {"id": f"c{uuid.uuid4().hex[:8]}", "name": pc["name"], "kind": pc["kind"]}
            table.table_columns.append(match)
        used.add(match["id"])
        mapping[pc["id"]] = match["id"]
    return mapping


def commit_paste(actor: ActorContext, project_id, data: dict, meta: CommandMeta) -> dict:
    """미리보기 결과를 한 번에 등록한다. 오류 행이 있으면 skip_error_rows=true일 때만 그 행을 건너뛴다."""
    project = _project_write(actor, project_id)
    text, number_column = _paste_input(data)
    unit = _unit(data.get("unit"))
    skip = data.get("skip_error_rows") is True

    def apply():
        Project.objects.select_for_update().get(id=project.id)
        table = formulation_table(project)
        preview = _mark_existing(parse_table(text, project.formulation_format, project.code, number_column), table)
        errors = [r for r in preview["rows"] if r["error"]]
        if errors and not skip:
            raise ValidationFailedError(fields={"rows": f"오류 행 {len(errors)}개(예: {errors[0]['line']}행 {errors[0]['error']})"})
        mapping = _merge_columns(table, preview["columns"])
        table.table_unit = unit
        table.save(update_fields=["table_columns", "table_unit"])
        columns_by_id = {c["id"]: c for c in table.table_columns}
        paste = TablePaste.objects.create(
            project=project, raw_text=text, raw_sha256=hashlib.sha256(text.encode()).hexdigest(), unit=unit,
            number_column=preview["number_column"], created_by_id=actor.user_id,
            skipped_rows=[{"line": r["line"], "code": r["code"], "error": r["error"]} for r in errors],
        )
        created = 0
        for r in preview["rows"]:
            if r["error"]:
                continue
            f = register_legacy_code(project.id, r["code"])
            cells = {mapping[k]: v for k, v in r["cells"].items()}
            v = FormulationVersion.objects.create(
                formulation=f, version_no=1, registration_status="STRUCTURED", created_by_id=actor.user_id,
                frozen_metadata={"cells": cells, "remark": r["remark"], "unit": unit,
                                 "source": {"paste_id": str(paste.id), "line": r["line"]}},
            )
            _components(v, columns_by_id, cells, unit)
            created += 1
        append_event(actor, "formulation_table.pasted", ResourceRef("project", project.id), meta, after_ref=f"paste:{paste.id} rows:{created}")
        return paste.id, created

    payload = {"t": hashlib.sha256(text.encode()).hexdigest(), "u": unit, "n": number_column, "s": skip}
    r = run_once(actor, "formulation_table.paste", str(project.id), meta, payload, apply)
    paste = TablePaste.objects.get(id=r.resource_id)
    return {"paste_id": str(paste.id), "created": r.version, "skipped": paste.skipped_rows}


# ---- 조회 ----

def _latest(f: Formulation):
    return f.versions.order_by("-version_no").first()


def row_view(f: Formulation, v) -> dict:
    meta_ = v.frozen_metadata if v else {}
    return {
        "formulation_id": str(f.id), "code": f.code,
        "version_id": str(v.id) if v else None, "version_no": v.version_no if v else None,
        "cells": meta_.get("cells", {}), "remark": meta_.get("remark", ""), "unit": meta_.get("unit", ""),
    }


def get_table(actor: ActorContext, project_id) -> dict:
    project = get_or_404(Project, project_id, "project_id")
    authorize(actor, "notes.read", ResourceRef("project", project.id))
    table = _existing_table(project)
    formulations = Formulation.objects.filter(collection=table).order_by("seq") if table else []
    return {
        "project_id": str(project.id), "project_code": project.code, "format": project.formulation_format,
        "unit": table.table_unit if table else "", "columns": table.table_columns if table else [],
        "rows": [row_view(f, _latest(f)) for f in formulations],
    }


# ---- 입력 폼 ----

def add_column(actor: ActorContext, project_id, data: dict, meta: CommandMeta) -> dict:
    project = _project_write(actor, project_id)
    name = str(data.get("name") or "").strip()
    kind = data.get("kind", "NUMBER")
    if not name or len(name) > 100 or kind not in KINDS:
        raise ValidationFailedError(fields={"name": "열 이름(100자 이내)과 종류(숫자/글자)를 확인하세요."})

    def apply():
        Project.objects.select_for_update().get(id=project.id)
        table = formulation_table(project)
        table.table_columns.append({"id": f"c{uuid.uuid4().hex[:8]}", "name": name, "kind": kind})
        table.save(update_fields=["table_columns"])
        append_event(actor, "formulation_table.column_added", ResourceRef("project", project.id), meta, after_ref=name)
        return table.id, len(table.table_columns)

    r = run_once(actor, "formulation_table.column", str(project.id), meta, {"n": name, "k": kind}, apply)
    return Collection.objects.get(id=r.resource_id).table_columns[r.version - 1]


def set_unit(actor: ActorContext, project_id, data: dict, meta: CommandMeta) -> dict:
    project = _project_write(actor, project_id)
    unit = _unit(data.get("unit"))
    with transaction.atomic():
        table = formulation_table(project)
        Collection.objects.filter(id=table.id).update(table_unit=unit)
        append_event(actor, "formulation_table.unit_set", ResourceRef("project", project.id), meta, after_ref=unit)
    return {"unit": unit}


def save_row(actor: ActorContext, formulation_id, data: dict, meta: CommandMeta) -> dict:
    """행 저장 = 새 배합 버전(불변). 이미 노트가 참조한 값은 바뀌지 않는다(규칙 5)."""
    f = get_or_404(Formulation, formulation_id, "formulation_id")
    table = f.collection
    if not table.is_formulation_table:
        raise ValidationFailedError(fields={"formulation_id": "프로젝트 배합표의 행이 아닙니다."})
    _project_write(actor, table.project_id)
    raw = data.get("cells") if isinstance(data.get("cells"), dict) else {}
    columns_by_id = {c["id"]: c for c in table.table_columns}
    if set(raw) - set(columns_by_id):
        raise ValidationFailedError(fields={"cells": "배합표에 없는 열입니다."})
    cells, errors = {}, {}
    for cid, col in columns_by_id.items():
        value = str(raw.get(cid) or "").strip()
        if col["kind"] == "TEXT":
            cells[cid] = value[:300]
        elif value in ZERO:
            cells[cid] = "0"
        elif PLAIN_NUMBER.match(value):
            cells[cid] = value
        else:
            errors[f"cells.{cid}"] = f"{col['name']}: 숫자를 입력하세요."
    if errors:
        raise ValidationFailedError(fields=errors)
    remark = str(data.get("remark") or "").strip()[:300]
    expected = data.get("expected_version_no")
    unit = table.table_unit
    if not unit and any(c["kind"] == "NUMBER" for c in columns_by_id.values()):
        raise ValidationFailedError(fields={"unit": "단위(% / g)를 먼저 고르세요."})

    def apply():
        Formulation.objects.select_for_update().get(id=f.id)
        latest = _latest(f)
        if (latest.version_no if latest else None) != expected:
            raise StateConflictError("다른 사람이 먼저 이 배합을 고쳤습니다. 최신 값을 확인하세요.")
        same = latest and latest.frozen_metadata.get("cells") == cells and latest.frozen_metadata.get("remark") == remark \
            and latest.frozen_metadata.get("unit") == unit
        if same:
            return latest.id, latest.version_no
        v = FormulationVersion.objects.create(
            formulation=f, version_no=(latest.version_no if latest else 0) + 1, registration_status="STRUCTURED",
            created_by_id=actor.user_id, frozen_metadata={"cells": cells, "remark": remark, "unit": unit, "source": {"form": True}},
        )
        _components(v, columns_by_id, cells, unit)
        append_event(actor, "formulation.version_created", ResourceRef("formulation_version", v.id), meta)
        return v.id, v.version_no

    r = run_once(actor, "formulation_table.row", str(f.id), meta, {"c": cells, "r": remark, "e": expected}, apply)
    return {"version_id": str(r.resource_id), "version_no": r.version}

