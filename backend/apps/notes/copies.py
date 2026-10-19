"""새 실험 복제·같은 실험 후속 기록 (FR-023, FR-005, AT-066·AT-067).

복제는 언제나 새 노트 ID다. 결과·해석·서명·검토 상태는 옮기지 않는다.
원본의 최신 제출본(확정본 우선)을 기준으로 하고, 제출본이 없으면 열람 가능한 초안을 쓴다.
"""
from django.db import transaction

from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, NoteDraftView, ResourceRef
from apps.core.errors import ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import date_or_none, get_or_404
from apps.notes.contracts import DraftCreateInput
from apps.notes.models import DraftAttachment, Note, NoteRevision, NoteWorkingCopy
from apps.notes.services import (
    _apply_changes, _commit_version, _readable_draft, _view, create_note, list_attachments, snapshot_of,
)
from apps.notes.submission import can_view_revision
from apps.search.indexing import index_draft

MODES = {"NEW_EXPERIMENT", "FOLLOW_UP"}
# 화면 항목 → 노트 필드. 결과(result_*·interpretation)는 일부러 없다.
ITEMS = {"title": "title", "purpose": "purpose", "body": "body_json", "formulation_description": "formulation_description"}
EXTRA_ITEMS = {"formulation", "attachments"}


def _source(actor, note: Note) -> dict:
    rev_id = note.latest_finalized_revision_id or note.latest_submitted_revision_id
    rev = NoteRevision.objects.filter(id=rev_id).select_related("note").first() if rev_id else None
    if rev and can_view_revision(actor, rev):
        return rev.snapshot_json
    d = _readable_draft(actor, note.id).draft  # 제출본이 없으면 본인(또는 인계받은) 초안만
    return {**snapshot_of(d), "attachments": list_attachments(note)}


def copy_note(actor: ActorContext, source_note_id, data: dict, meta: CommandMeta) -> NoteDraftView:
    source = get_or_404(Note, source_note_id, "note_id")
    mode = data.get("mode")
    items = data.get("items") if isinstance(data.get("items"), list) else None
    if mode not in MODES:
        raise ValidationFailedError(fields={"mode": "새 실험 복제(NEW_EXPERIMENT) 또는 같은 실험 후속(FOLLOW_UP)을 고르세요."})
    if items is None or set(items) - set(ITEMS) - EXTRA_ITEMS:
        raise ValidationFailedError(fields={"items": "복제할 수 없는 항목이 있습니다(결과·서명·검토 상태는 복제하지 않음)."})
    snap = _source(actor, source)
    authorize(actor, "notes.create", ResourceRef("project", source.project_id))
    work_date = date_or_none(data.get("work_date"), "work_date")

    changes = {field: snap.get(field) for item, field in ITEMS.items() if item in items and snap.get(field) is not None}
    if mode == "FOLLOW_UP":
        if snap.get("primary_experiment_state") != "LINKED" or not snap.get("primary_experiment_id"):
            raise ValidationFailedError(fields={"mode": "원본에 연결된 실험이 없어 같은 실험 후속 기록을 만들 수 없습니다."})
        changes.update(primary_experiment_state="LINKED", primary_experiment_id=snap["primary_experiment_id"])
    if "formulation" in items and snap.get("primary_formulation_state") == "LINKED":
        changes.update(primary_formulation_state="LINKED", primary_formulation_version_id=snap["primary_formulation_version_id"])
    attachments = [a["asset_version_id"] for a in snap.get("attachments", [])] if "attachments" in items else []
    if attachments:
        from apps.assets.models import AssetVersion

        for av in AssetVersion.objects.filter(id__in=attachments).select_related("asset"):
            authorize(actor, "assets.read", ResourceRef("collection", av.asset.collection_id))

    def apply():
        view = create_note(actor, DraftCreateInput(project_id=source.project_id, work_date=work_date), meta)
        note = Note.objects.select_related("project").get(id=view.note_id)
        with transaction.atomic():
            d = NoteWorkingCopy.objects.select_for_update().get(note=note)
            if changes:
                _apply_changes(actor, note, d, changes)  # 실험·배합 연결 검증을 저장과 같은 규칙으로
                _commit_version(actor, note, d, d.row_version, meta)
            Note.objects.filter(id=note.id).update(copied_from=source, copy_mode=mode)
            for av_id in attachments:
                DraftAttachment.objects.get_or_create(note=note, asset_version_id=av_id, defaults={"added_by_id": actor.user_id})
            append_event(actor, "note.copied", ResourceRef("note", note.id), meta, after_ref=f"from:{source.id} {mode}")
            index_draft(note)
        return note.id, 0

    payload = {"m": mode, "i": sorted(items), "d": data.get("work_date")}
    r = run_once(actor, "notes.copy", str(source.id), meta, payload, apply)
    note = Note.objects.select_related("project").get(id=r.resource_id)
    return _view(note, note.draft)
