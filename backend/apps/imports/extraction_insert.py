"""첨부 추출 결과 확인·선택 삽입 (FR-022, A-09, AT-065).

이 노트에 첨부한 원본만 대상으로 한다. 추출 결과는 사용자가 확인하고 고른 조각만 본문 끝에 넣고,
원본 위치(줄·행·문단·쪽)와 추출기 버전을 출처 문단과 ExtractionInsert에 남긴다. 추출 실패·미지원은 넣을 수 없다.
"""
import json

from apps.assets import storage
from apps.assets.models import AssetVersion
from apps.assets.processing import EXTRACTOR_ID, EXTRACTOR_VERSION, SEGMENTERS
from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, NoteDraftView, ResourceRef
from apps.core.errors import StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import get_or_404
from apps.imports.insert import _cell
from apps.imports.models import ExtractionInsert
from apps.notes import body as body_doc
from apps.notes.models import DraftAttachment, Note, NoteWorkingCopy
from apps.notes.services import (
    MAX_BODY_BYTES, DraftVersionConflict, _commit_version, _readable_draft, _require_editable, _view,
)


def _attached_version(actor, note, version_id) -> AssetVersion:
    v = get_or_404(AssetVersion, version_id, "asset_version_id")
    authorize(actor, "assets.read", ResourceRef("collection", v.asset.collection_id))
    if not DraftAttachment.objects.filter(note=note, asset_version=v).exists():
        raise ValidationFailedError(fields={"asset_version_id": "이 노트에 첨부한 원본만 고를 수 있습니다."})
    return v


def _segments(v: AssetVersion) -> tuple:
    """(상태, 종류, 조각). 저장된 추출 상태가 성공이 아니면 조각을 내지 않는다."""
    if v.declared_type not in SEGMENTERS:
        return "UNSUPPORTED", None, []
    if v.scan.state != "CLEAN":
        return "NOT_AVAILABLE", None, []
    art = v.extractions.filter(extractor_id=EXTRACTOR_ID, extractor_version=EXTRACTOR_VERSION).first()
    if art is None:
        return "QUEUED", None, []
    if art.status != "SUCCEEDED":
        return art.status, None, []
    kind, segment = SEGMENTERS[v.declared_type]
    try:
        return "SUCCEEDED", kind, segment(storage.read_bytes(v.storage_key))
    except Exception:  # noqa: BLE001 — 원본은 그대로 두고 추출 실패로만 표시
        return "FAILED", None, []


def extraction_preview(actor: ActorContext, note_id, version_id) -> dict:
    note = _readable_draft(actor, note_id)
    v = _attached_version(actor, note, version_id)
    status, kind, segs = _segments(v)
    return {"asset_version_id": str(v.id), "filename": v.original_filename, "version_no": v.version_no,
            "status": status, "kind": kind, "segments": segs}


def _nodes(kind, chosen: list, source_line: str) -> list:
    if kind == "TABLE":
        width = max(len(s["cells"]) for s in chosen)
        rows = [{"type": "tableRow", "content": [_cell("tableCell", c) for c in s["cells"] + [""] * (width - len(s["cells"]))]}
                for s in chosen]
        blocks = [{"type": "table", "content": rows}]
    else:
        blocks = [{"type": "paragraph", "content": [{"type": "text", "text": s["text"]}]} for s in chosen]
    return blocks + [{"type": "paragraph", "content": [{"type": "text", "text": source_line}]}]


def insert_extraction(actor: ActorContext, note_id, data: dict, meta: CommandMeta) -> NoteDraftView:
    note = _readable_draft(actor, note_id)
    _require_editable(actor, note)
    v = _attached_version(actor, note, data.get("asset_version_id"))
    if data.get("confirmed") is not True:
        raise ValidationFailedError(fields={"confirmed": "추출 결과를 원문과 확인한 뒤 넣으세요."})
    status, kind, segs = _segments(v)
    if status != "SUCCEEDED":
        raise StateConflictError("추출 결과가 없어 넣을 수 없습니다. 원본은 그대로 보관되어 있습니다.")
    ids = data.get("segment_ids")
    if not isinstance(ids, list) or not ids or not all(isinstance(i, str) for i in ids):
        raise ValidationFailedError(fields={"segment_ids": "넣을 부분을 고르세요."})
    wanted = set(ids)
    chosen = [s for s in segs if s["id"] in wanted]  # 원본 순서
    if len(chosen) != len(wanted):
        raise ValidationFailedError(fields={"segment_ids": "추출 결과에 없는 부분이 있습니다."})
    expected = data.get("expected_draft_version")
    if not isinstance(expected, int) or isinstance(expected, bool):
        raise ValidationFailedError(fields={"expected_draft_version": "초안 버전이 필요합니다."})
    source_line = (f"출처: {v.original_filename} v{v.version_no} · {', '.join(s['locator'] for s in chosen)}"
                   f" (추출기 {EXTRACTOR_ID} {EXTRACTOR_VERSION})")
    nodes = _nodes(kind, chosen, source_line)

    def apply():
        d = NoteWorkingCopy.objects.select_for_update().get(note=note)
        if d.row_version != expected:
            raise DraftVersionConflict()
        doc = body_doc.to_doc(d.body_json)
        doc = {**doc, "content": [*doc.get("content", []), *nodes]}
        if len(json.dumps(doc, ensure_ascii=False).encode()) > MAX_BODY_BYTES:
            raise ValidationFailedError(fields={"body_json": "본문이 너무 커집니다. 고른 부분을 줄이세요."})
        d.body_json, d.body_schema_version = body_doc.validate(doc), body_doc.SCHEMA_VERSION
        _commit_version(actor, note, d, expected, meta)
        rec = ExtractionInsert.objects.create(
            note=note, asset_version=v, extractor_id=EXTRACTOR_ID, extractor_version=EXTRACTOR_VERSION,
            segment_ids=[s["id"] for s in chosen], locators=[s["locator"] for s in chosen],
            draft_version_after=d.row_version, created_by_id=actor.user_id,
        )
        append_event(actor, "note.extraction_inserted", ResourceRef("note", note.id), meta, after_ref=f"extraction:{rec.id}")
        return note.id, d.row_version

    run_once(actor, "imports.insert_extraction", str(note.id), meta, {"v": str(v.id), "s": sorted(wanted), "e": expected}, apply)
    fresh = Note.objects.select_related("project").get(id=note.id)
    return _view(fresh, fresh.draft)
