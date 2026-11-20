"""프로젝트 배합표: 기존 시트 붙여넣기 이관과 입력 폼 (FR-021, A-18·A-23~A-25, A-49·A-63, D-17·D-22, T29).

프로젝트에 배합표가 여러 개일 수 있다. 쓰기 함수의 `target`은 배합표 ID 또는 프로젝트 ID(= 기본 표 별칭)다.
번호는 프로젝트 범위로 유일하다.

값 규칙(숫자 열만): `-`·빈 칸 = 0, `숫자 (메모)` = 값 + 비고. 글자 열은 받은 그대로 둔다.
행 값은 FormulationVersion(불변)에 고정한다. 열 목록·단위는 표 화면 구성이다.
"""
import copy
import hashlib
import re
import unicodedata
import uuid
from decimal import Decimal

from django.db import transaction

from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.catalog.models import FormulationTable, Formulation, FormulationComponent, FormulationVersion, Material, code_key
from apps.catalog.numbering import (
    issue_format, next_serial, parse, project_codes, register_legacy_code, render, table_codes_taken,
)
from apps.catalog.services import _project_write, table_owner
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import NotFoundError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import get_or_404, uuid_of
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
            error = "배합번호가 비어 있어요."
        elif code_key(code) in seen:
            error = "붙여넣기 안에서 겹치는 배합번호예요."
        seen.add(code_key(code))
        out.append({"line": line, "code": code, "cells": cells, "remark": "; ".join(remarks), "error": error})
    return {
        "number_column": num, "number_column_name": header[num],
        "columns": [{"id": c["id"], "name": c["name"], "kind": c["kind"]} for c in columns],
        "rows": out,
    }


def _mark_existing(preview: dict, project) -> dict:
    """프로젝트의 모든 배합표에 있는 번호와 겹치면 오류 행(번호는 프로젝트 범위, T29)."""
    existing = set(Formulation.objects.filter(table__project=project)
                   .values_list("code_key", flat=True))
    for r in preview["rows"]:
        if not r["error"] and code_key(r["code"]) in existing:
            r["error"] = "이미 배합표에 있는 배합번호예요."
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


def _find_table(target):
    return FormulationTable.objects.filter(id=uuid_of(target, "table_id")).first()


def _require_table_owner(actor, table):
    """표 안의 모든 쓰기 = Author ∧ 표 소유자(소유자 없으면 Author 누구나, T29 결정)."""
    authorize(actor, "catalog.manage", ResourceRef("project", table.project_id), owner_id=table_owner(table))


def _table_of(actor, target, meta):
    """쓰기 대상 (프로젝트, 배합표). 권한·ACTIVE·소유자 검사. 프로젝트 ID(기본 표 별칭)는 이미 있는 표만 가리킨다."""
    table = _find_table(target)
    if table:
        project = _project_write(actor, table.project_id)
    else:
        project = _project_write(actor, target)
        table = _tables(project).first()
        if table is None:  # 코드 없는 기본 표를 새로 만들지 않는다(표 코드 필수, T29)
            raise StateConflictError("배합표가 없어요. 먼저 표 코드를 정해 배합표를 만드세요.")
    _require_table_owner(actor, table)
    return project, table


def _locked(project, table):
    """프로젝트 잠금(발급·열·붙여넣기 직렬화) 뒤 최신 표를 다시 읽는다."""
    Project.objects.select_for_update().get(id=project.id)
    return FormulationTable.objects.get(id=table.id)


def default_table(actor: ActorContext, project_id, meta: CommandMeta):
    """기본 표 ID. 표가 없으면 409."""
    return _table_of(actor, project_id, meta)[1].id


def preview_paste(actor: ActorContext, target, data: dict) -> dict:
    table = _find_table(target)
    project = _project_write(actor, table.project_id if table else target)
    text, number_column = _paste_input(data)
    preview = parse_table(text, project.formulation_format or "PROJECT_SERIAL", project.code, number_column)
    return _mark_existing(preview, project)


# ---- 등록 ----

def _components(version, columns_by_id, cells, unit):
    for order, (cid, value) in enumerate(cells.items()):
        col = columns_by_id[cid]
        if col["kind"] == "NUMBER":
            FormulationComponent.objects.create(
                formulation_version=version, row_order=order, amount_text=value, amount_decimal=Decimal(value),
                unit=unit, display_text=col["name"][:300], material_id=col.get("material_id"),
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


def commit_paste(actor: ActorContext, target, data: dict, meta: CommandMeta) -> dict:
    """미리보기 결과를 한 번에 등록한다. 오류 행이 있으면 skip_error_rows=true일 때만 그 행을 건너뛴다."""
    project, table = _table_of(actor, target, meta)
    text, number_column = _paste_input(data)
    unit = _unit(data.get("unit"))
    skip = data.get("skip_error_rows") is True

    def apply():
        tbl = _locked(project, table)
        preview = _mark_existing(parse_table(text, project.formulation_format or "PROJECT_SERIAL", project.code, number_column), project)
        errors = [r for r in preview["rows"] if r["error"]]
        if errors and not skip:
            raise ValidationFailedError(fields={"rows": f"오류 행 {len(errors)}개(예: {errors[0]['line']}행 {errors[0]['error']})"})
        mapping = _merge_columns(tbl, preview["columns"])
        tbl.table_unit = unit
        tbl.save(update_fields=["table_columns", "table_unit"])
        columns_by_id = {c["id"]: c for c in tbl.table_columns}
        paste = TablePaste.objects.create(
            project=project, raw_text=text, raw_sha256=hashlib.sha256(text.encode()).hexdigest(), unit=unit,
            number_column=preview["number_column"], created_by_id=actor.user_id,
            skipped_rows=[{"line": r["line"], "code": r["code"], "error": r["error"]} for r in errors],
        )
        created = 0
        for r in preview["rows"]:
            if r["error"]:
                continue
            f = register_legacy_code(project.id, r["code"], tbl)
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
    r = run_once(actor, "formulation_table.paste", str(table.id), meta, payload, apply)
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


def _columns_view(table) -> list:
    return [{**c, "material_id": c.get("material_id")} for c in table.table_columns]


def _owner_views(tables) -> dict:
    """표 ID → 소유자 {id, display_name}. None = 소유자 없는 옛 표(Author 누구나 쓴다). table_owner와 같은 기준을 한 번에 조회."""
    from apps.accounts.models import User
    from apps.audit.models import AuditEvent

    owners = {}
    for e in AuditEvent.objects.filter(action__in=("formulation_table.created", "formulation_table.copied"),
                                       resource_id__in=[t.id for t in tables]).order_by("at"):
        owners.setdefault(e.resource_id, e.actor_id)
    creators = dict(Project.objects.filter(id__in={t.project_id for t in tables}).values_list("id", "created_by_id"))
    uid = {t.id: owners.get(t.id) or creators.get(t.project_id) for t in tables}
    users = {u.id: u for u in User.objects.filter(id__in={v for v in uid.values() if v})}
    return {tid: ({"id": str(users[v].id), "display_name": users[v].display_name} if v in users else None)
            for tid, v in uid.items()}


def _summary(t: FormulationTable, owner=...) -> dict:
    owner = _owner_views([t])[t.id] if owner is ... else owner
    return {"id": str(t.id), "name": t.name, "role": t.table_role, "code": t.table_code, "position": t.table_position,
            "unit": t.table_unit, "owner": owner}


def _tables(project):
    return FormulationTable.objects.filter(project=project).order_by("table_position", "name")


def _guide(project, table) -> tuple:
    """표가 없으면 (1, 3, \"\")."""
    if not table:
        return 1, 3, ""
    serial, width, prefix, _ = _next_number(project, table)
    return serial, width, prefix


def get_table(actor: ActorContext, target) -> dict:
    """target = 배합표 ID 또는 프로젝트 ID(= 기본 표). 기본 표가 없으면 table_id=null의 빈 표."""
    table = _find_table(target)
    project = table.project if table else get_or_404(Project, target, "project_id")
    authorize(actor, "notes.read", ResourceRef("project", project.id))
    table = table or _tables(project).first()
    formulations = list(Formulation.objects.filter(table=table).order_by("seq")) if table else []
    return {
        "table_id": str(table.id) if table else None, "project_id": str(project.id), "project_code": project.code,
        "name": table.name if table else f"{project.code} 배합표", "role": table.table_role if table else "",
        "code": table.table_code if table else None, "owner": _owner_views([table])[table.id] if table else None,
        "position": table.table_position if table else 1, "format": issue_format(project),
        "unit": table.table_unit if table else "", "columns": _columns_view(table) if table else [],
        "rows": [row_view(f, _latest(f)) for f in formulations],
        **dict(zip(("next_serial", "serial_width", "number_prefix"), _guide(project, table))),
    }


def list_tables(actor: ActorContext, project_id) -> list:
    project = get_or_404(Project, project_id, "project_id")
    authorize(actor, "notes.read", ResourceRef("project", project.id))
    tables = list(_tables(project))
    owners = _owner_views(tables)
    return [_summary(t, owners[t.id]) for t in tables]


# ---- 표 만들기 ----

def _table_fields(data: dict) -> tuple:
    name, role = str(data.get("name") or "").strip(), str(data.get("role") or "").strip()
    if not name or len(name) > 200:
        raise ValidationFailedError(fields={"name": "배합표 이름(200자 이내)을 입력하세요."})
    if len(role) > 50:
        raise ValidationFailedError(fields={"role": "역할은 50자 이내예요."})
    code = unicodedata.normalize("NFC", str(data.get("code") or "").strip())
    if not re.fullmatch(r"[A-Za-z0-9가-힣]{1,10}", code):  # 영문·숫자·한글 음절만(하이픈·공백 불가), 1~10자
        raise ValidationFailedError(fields={"code": "표 코드는 영문·숫자·한글 1~10자예요(하이픈·공백 불가)."})
    return name, role, code


def _new_table(project, name, role, code) -> FormulationTable:
    """프로젝트 잠금 안에서 부른다. 표 코드는 프로젝트 안에서 대소문자 구분 없이 유일하다."""
    if code.casefold() in table_codes_taken(project):
        raise ValidationFailedError(fields={"code": "이 프로젝트에 이미 있는 표 코드예요."})
    last = _tables(project).order_by("-table_position").values_list("table_position", flat=True).first() or 0
    return FormulationTable.objects.create(project=project, name=name, table_role=role, table_code=code,
                                           table_position=last + 1)


def create_table(actor: ActorContext, project_id, data: dict, meta: CommandMeta) -> dict:
    project = _project_write(actor, project_id)
    name, role, code = _table_fields(data)

    def apply():
        Project.objects.select_for_update().get(id=project.id)
        t = _new_table(project, name, role, code)
        append_event(actor, "formulation_table.created", ResourceRef("formulation_table", t.id), meta, after_ref=name)
        return t.id, 0

    r = run_once(actor, "formulation_table.create", str(project.id), meta, {"n": name, "r": role, "c": code}, apply)
    return _summary(FormulationTable.objects.get(id=r.resource_id))


def update_table(actor: ActorContext, target, data: dict, meta: CommandMeta) -> dict:
    """이름·역할만 고친다(표 소유자). 코드는 만든 뒤 바꾸지 않는다. 표 삭제는 없다."""
    table = _find_table(target)
    if table is None:
        raise NotFoundError()
    if "code" in data:
        raise ValidationFailedError(fields={"code": "표 코드는 바꿀 수 없어요."})
    _project_write(actor, table.project_id)
    _require_table_owner(actor, table)
    if "name" in data:
        table.name = str(data["name"] or "").strip()
        if len(table.name) > 200:
            raise ValidationFailedError(fields={"name": "배합표 이름은 200자 이내예요."})
    if "role" in data:
        table.table_role = str(data["role"] or "").strip()
        if len(table.table_role) > 50:
            raise ValidationFailedError(fields={"role": "역할은 50자 이내예요."})
    with transaction.atomic():
        table.save(update_fields=["name", "table_role"])
        append_event(actor, "formulation_table.updated", ResourceRef("formulation_table", table.id), meta, after_ref=table.name)
    return _summary(table)


def copy_table(actor: ActorContext, target, data: dict, meta: CommandMeta) -> dict:
    """원본 표의 열과 모든 행의 최신 값을 새 표로 복사한다. 새 표는 호출자 소유, 번호는 새 표 코드로 001부터."""
    source = _find_table(target)
    if source is None:
        raise NotFoundError()
    project = _project_write(actor, source.project_id)  # 원본 소유자일 필요는 없다
    name, role, code = _table_fields(data)

    def apply():
        Project.objects.select_for_update().get(id=project.id)
        t = _new_table(project, name, role, code)
        src = FormulationTable.objects.get(id=source.id)  # 잠금 뒤 최신 열·단위
        t.table_columns, t.table_unit = copy.deepcopy(src.table_columns), src.table_unit
        t.save(update_fields=["table_columns", "table_unit"])
        columns_by_id = {c["id"]: c for c in t.table_columns}
        for n, f in enumerate(Formulation.objects.filter(table=source).order_by("seq"), start=1):
            new = register_legacy_code(project.id, f"{project.code}-{code}-{n:03d}", t)
            v = _latest(f)
            if v is None:
                continue
            md = v.frozen_metadata
            nv = FormulationVersion.objects.create(
                formulation=new, version_no=1, registration_status="STRUCTURED", created_by_id=actor.user_id,
                frozen_metadata={"cells": md.get("cells", {}), "remark": md.get("remark", ""), "unit": md.get("unit", ""),
                                 "source": {"copied_from": str(v.id)}})
            _components(nv, columns_by_id, nv.frozen_metadata["cells"], nv.frozen_metadata["unit"])
        append_event(actor, "formulation_table.copied", ResourceRef("formulation_table", t.id), meta,
                     before_ref=source.name, after_ref=name)
        return t.id, 0

    r = run_once(actor, "formulation_table.copy", str(source.id), meta, {"n": name, "r": role, "c": code}, apply)
    return {"table_id": str(r.resource_id)}


# ---- 입력 폼 ----

def add_column(actor: ActorContext, target, data: dict, meta: CommandMeta) -> dict:
    project, table = _table_of(actor, target, meta)
    material = None
    if data.get("material_id"):
        if data.get("name"):
            raise ValidationFailedError(fields={"material_id": "원료 열과 이름 열 중 하나만 보내세요."})
        material = get_or_404(Material, data["material_id"], "material_id")
        name, kind = material.name[:100], "NUMBER"  # 이름은 추가 시점 스냅샷(O-30)
    else:
        name, kind = str(data.get("name") or "").strip(), data.get("kind", "NUMBER")
        if not name or len(name) > 100 or kind not in KINDS:
            raise ValidationFailedError(fields={"name": "열 이름(100자 이내)과 단위를 확인하세요."})
    mid = str(material.id) if material else None

    def apply():
        tbl = _locked(project, table)
        if mid and any(c.get("material_id") == mid for c in tbl.table_columns):
            raise ValidationFailedError(fields={"material_id": f"이미 이 배합표에 있는 원료예요: {name}"})
        tbl.table_columns.append({"id": f"c{uuid.uuid4().hex[:8]}", "name": name, "kind": kind, "material_id": mid})
        tbl.save(update_fields=["table_columns"])
        append_event(actor, "formulation_table.column_added", ResourceRef("project", project.id), meta,
                     after_ref=material.code if material else name)
        return tbl.id, len(tbl.table_columns)

    r = run_once(actor, "formulation_table.column", str(table.id), meta, {"n": name, "k": kind, "m": mid}, apply)
    return _columns_view(FormulationTable.objects.get(id=r.resource_id))[r.version - 1]


def set_unit(actor: ActorContext, target, data: dict, meta: CommandMeta) -> dict:
    project, table = _table_of(actor, target, meta)
    unit = _unit(data.get("unit"))
    with transaction.atomic():
        FormulationTable.objects.filter(id=table.id).update(table_unit=unit)
        append_event(actor, "formulation_table.unit_set", ResourceRef("project", project.id), meta, after_ref=unit)
    return {"unit": unit}


def _clean_cells(columns_by_id: dict, raw: dict) -> dict:
    """저장·발급 공통 셀 검증: 없는 열 422, 숫자 열 숫자 검사(`-`·빈값 = 0), 글자 열 300자."""
    if set(raw) - set(columns_by_id):
        raise ValidationFailedError(fields={"cells": "배합표에 없는 열이에요."})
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
    return cells


def _need_unit(table, columns_by_id):
    if not table.table_unit and any(c["kind"] == "NUMBER" for c in columns_by_id.values()):
        raise ValidationFailedError(fields={"unit": "단위(% / g)를 먼저 고르세요."})


def save_row(actor: ActorContext, formulation_id, data: dict, meta: CommandMeta) -> dict:
    """행 저장 = 새 배합 버전(불변). 이미 노트가 참조한 값은 바뀌지 않는다(규칙 5). 만든 사람만 고친다(A-52)."""
    f = get_or_404(Formulation, formulation_id, "formulation_id")
    table = f.table
    if table is None:
        raise ValidationFailedError(fields={"formulation_id": "프로젝트 배합표의 행이 아니에요."})
    _project_write(actor, table.project_id)
    _require_table_owner(actor, table)
    raw = data.get("cells") if isinstance(data.get("cells"), dict) else {}
    columns_by_id = {c["id"]: c for c in table.table_columns}
    cells = _clean_cells(columns_by_id, raw)
    remark = str(data.get("remark") or "").strip()[:300]
    expected = data.get("expected_version_no")
    unit = table.table_unit
    _need_unit(table, columns_by_id)

    def apply():
        Formulation.objects.select_for_update().get(id=f.id)
        latest = _latest(f)
        if (latest.version_no if latest else None) != expected:
            raise StateConflictError("다른 사람이 먼저 이 배합을 고쳤어요. 최신 값을 확인하세요.")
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


# ---- 행 발급 (번호만 · 값 포함 · 복사) ----

def _positive_int(value, field):
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not str(value).isdigit() or int(value) < 1:
        raise ValidationFailedError(fields={field: "1 이상의 정수를 입력하세요."})
    return int(value)


def _next_number(project, tbl, requested=None) -> tuple:
    """(일련번호, 자릿수, 번호 앞글자, 배합번호). issue_formulation의 apply(잠금 안)와 get_table(잠금 없이, 안내용)이 같이 쓴다."""
    if tbl.table_code:  # 새 표: `약어-표코드-NNN`, 일련번호는 표마다 001부터(프로젝트 범위 유일성은 register_legacy_code가 검사)
        fmt, prefix = "PROJECT_SERIAL", f"{project.code}-{tbl.table_code}"
        codes = list(Formulation.objects.filter(table=tbl).order_by("seq").values_list("code", flat=True))
    else:
        fmt, prefix, codes = issue_format(project), project.code, project_codes(project)
    # 형식 3 프로젝트: 기존 일련번호와 겹치지 않게 최댓값 다음부터
    legacy = {p[1] for p in (parse("PROJECT_EXP", project.code, c) for c in codes) if p} \
        if project.formulation_format == "PROJECT_EXP" else frozenset()
    serial, width = next_serial(fmt, prefix, codes, requested, legacy)
    code = render(fmt, prefix, "", serial, width)
    while requested is None and Formulation.objects.filter(  # 프로젝트 어딘가에 이미 있으면 빈 번호까지 올린다
            table__project=project, code_key=code_key(code)).exists():
        serial += 1
        code = render(fmt, prefix, "", serial, width)
    return serial, width, render(fmt, prefix, "", 0, 1)[:-1], code


def issue_formulation(actor: ActorContext, target, data: dict, meta: CommandMeta) -> dict:
    """빈 행 입력의 서버 쪽: 프로젝트 안 다음 번호를 중복 없이 발급하고, 값이 있으면 버전 1까지 한 트랜잭션에 만든다(A-63)."""
    project, table = _table_of(actor, target, meta)
    if "experiment_code" in data:
        raise ValidationFailedError(fields={"experiment_code": "실험번호는 실험 페이지에서 붙여요(A-49)."})
    requested = _positive_int(data.get("serial"), "serial")
    copy_from = data.get("copy_from") or None
    has_cells = data.get("cells") is not None
    if copy_from and has_cells:
        raise ValidationFailedError(fields={"copy_from": "값 입력과 복사는 함께 보낼 수 없어요."})
    if has_cells and not isinstance(data["cells"], dict):
        raise ValidationFailedError(fields={"cells": "셀 값 형식이 올바르지 않아요."})
    columns_by_id = {c["id"]: c for c in table.table_columns}
    source = src_version = cells = None
    remark = ""
    if copy_from:
        source = get_or_404(Formulation, copy_from, "copy_from")
        if source.table_id != table.id:
            raise ValidationFailedError(fields={"copy_from": "원료 열과 값은 같은 배합표 안에서만 복사해요."})
        src_version = _latest(source)
        if src_version is None:
            raise ValidationFailedError(fields={"copy_from": "복사할 값이 없어요(번호만 있는 배합)."})
        cells, remark = src_version.frozen_metadata.get("cells", {}), src_version.frozen_metadata.get("remark", "")
    elif has_cells:
        cells, remark = _clean_cells(columns_by_id, data["cells"]), str(data.get("remark") or "").strip()[:300]
    if cells is not None:
        _need_unit(table, columns_by_id)

    def apply():
        tbl = _locked(project, table)
        serial, width, prefix, code = _next_number(project, tbl, requested)
        f = register_legacy_code(project.id, code, tbl)
        append_event(actor, "formulation.issued", ResourceRef("formulation", f.id), meta,
                     before_ref=source.code if source else "", after_ref=code)
        if cells is not None:
            unit = src_version.frozen_metadata.get("unit", "") if src_version else tbl.table_unit
            origin = {"copied_from": str(src_version.id)} if src_version else {"form": True}
            v = FormulationVersion.objects.create(
                formulation=f, version_no=1, registration_status="STRUCTURED", created_by_id=actor.user_id,
                frozen_metadata={"cells": cells, "remark": remark, "unit": unit, "source": origin},
            )
            _components(v, {c["id"]: c for c in tbl.table_columns}, cells, unit)
            append_event(actor, "formulation.version_created", ResourceRef("formulation_version", v.id), meta)
        return f.id, 0

    payload = {"s": requested, "c": data.get("cells"), "r": data.get("remark"), "cf": copy_from}
    r = run_once(actor, "formulations.issue", str(table.id), meta, payload, apply)
    f = Formulation.objects.get(id=r.resource_id)
    v = _latest(f)
    return {"formulation_id": str(f.id), "id": str(f.id), "code": f.code,
            "version_id": str(v.id) if v else None, "version_no": v.version_no if v else None}
