"""배합표 행·열 선택을 노트 본문 표로 삽입 (FR-021, AT-057·AT-061~AT-064).

삽입한 표는 고정 사본이다. 배합표를 나중에 고쳐도 노트 표는 바뀌지 않고, 노트에서 표를 고쳐도 배합표는 바뀌지 않는다.
"""
import json
import uuid

from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.catalog.models import Collection, FormulationVersion
from apps.core.contracts import ActorContext, CommandMeta, NoteDraftView, ResourceRef
from apps.core.errors import ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import get_or_404
from apps.imports.models import NoteTableInsert
from apps.notes import body as body_doc
from apps.notes.models import Note, NoteWorkingCopy
from apps.notes.services import (
    MAX_BODY_BYTES, DraftVersionConflict, _commit_version, _readable_draft, _require_editable, _view,
)
from apps.projects.models import Project


def _cell(kind: str, text: str) -> dict:
    para = {"type": "paragraph", "content": [{"type": "text", "text": text}]} if text else {"type": "paragraph"}
    return {"type": kind, "content": [para]}


def build_table(columns: list, versions: list, include_remark: bool) -> dict:
    units = {v.frozen_metadata.get("unit", "") for v in versions}
    shared = units.pop() if len(units) == 1 else None

    def head(c):
        return f"{c['name']} ({shared})" if c["kind"] == "NUMBER" and shared else c["name"]

    def value(c, v):
        text = v.frozen_metadata.get("cells", {}).get(c["id"], "")
        unit = v.frozen_metadata.get("unit", "")
        return f"{text} {unit}" if c["kind"] == "NUMBER" and shared is None and unit and text else text

    header = ["배합번호", *map(head, columns)] + (["비고"] if include_remark else [])
    rows = [{"type": "tableRow", "content": [_cell("tableHeader", h) for h in header]}]
    for v in versions:
        texts = [v.formulation.code, *(value(c, v) for c in columns)]
        if include_remark:
            texts.append(v.frozen_metadata.get("remark", ""))
        rows.append({"type": "tableRow", "content": [_cell("tableCell", t) for t in texts]})
    return {"type": "table", "content": rows}


def _ids(value, field) -> list:
    if not isinstance(value, list) or not value or not all(isinstance(x, str) for x in value) or len(value) > 500:
        raise ValidationFailedError(fields={field: "하나 이상 고르세요."})
    return list(dict.fromkeys(value))


def _uuids(values) -> list:
    out = []
    for v in values:
        try:
            out.append(uuid.UUID(v))
        except ValueError:
            pass  # 없는 버전으로 취급 → 개수 검사에서 거부
    return out


def insert_table(actor: ActorContext, note_id, data: dict, meta: CommandMeta) -> NoteDraftView:
    note = _readable_draft(actor, note_id)
    _require_editable(actor, note)
    source = get_or_404(Project, data.get("source_project_id"), "source_project_id")
    authorize(actor, "notes.read", ResourceRef("project", source.id))  # 고른 값만 대상 노트에 공개한다
    table = Collection.objects.filter(project=source, is_formulation_table=True).order_by("table_position", "name").first()
    if table is None:
        raise ValidationFailedError(fields={"source_project_id": "이 프로젝트에는 배합표가 없습니다."})
    version_ids, column_ids = _ids(data.get("version_ids"), "version_ids"), _ids(data.get("column_ids"), "column_ids")
    versions = list(FormulationVersion.objects.filter(id__in=_uuids(version_ids), formulation__collection=table)
                    .select_related("formulation").order_by("formulation__seq"))
    if len(versions) != len(version_ids):
        raise ValidationFailedError(fields={"version_ids": "배합표에 없는 배합 버전이 있습니다."})
    by_id = {c["id"]: c for c in table.table_columns}
    if set(column_ids) - set(by_id):
        raise ValidationFailedError(fields={"column_ids": "배합표에 없는 열이 있습니다."})
    columns = [c for c in table.table_columns if c["id"] in column_ids]  # 배합표 열 순서
    include_remark = data.get("include_remark") is True
    expected = data.get("expected_draft_version")
    if not isinstance(expected, int) or isinstance(expected, bool):
        raise ValidationFailedError(fields={"expected_draft_version": "초안 버전이 필요합니다."})
    node = build_table(columns, versions, include_remark)

    def apply():
        d = NoteWorkingCopy.objects.select_for_update().get(note=note)
        if d.row_version != expected:
            raise DraftVersionConflict()
        doc = body_doc.to_doc(d.body_json)
        doc = {**doc, "content": [*doc.get("content", []), node]}
        if len(json.dumps(doc, ensure_ascii=False).encode()) > MAX_BODY_BYTES:
            raise ValidationFailedError(fields={"body_json": "본문이 너무 커집니다. 고른 행·열을 줄이세요."})
        d.body_json, d.body_schema_version = body_doc.validate(doc), body_doc.SCHEMA_VERSION
        _commit_version(actor, note, d, expected, meta)
        rec = NoteTableInsert.objects.create(
            note=note, source_project=source, formulation_version_ids=[str(v.id) for v in versions],
            column_ids=[c["id"] for c in columns], columns_snapshot=columns, include_remark=include_remark,
            draft_version_after=d.row_version, created_by_id=actor.user_id,
        )
        append_event(actor, "note.table_inserted", ResourceRef("note", note.id), meta, after_ref=f"insert:{rec.id}")
        return note.id, d.row_version

    payload = {"s": str(source.id), "v": version_ids, "c": column_ids, "r": include_remark, "e": expected}
    run_once(actor, "imports.insert_table", str(note.id), meta, payload, apply)
    fresh = Note.objects.select_related("project").get(id=note.id)
    return _view(fresh, fresh.draft)
