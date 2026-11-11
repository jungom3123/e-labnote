"""새 실험 복제·같은 실험 후속 기록 (FR-023, FR-005, AT-066·AT-067).

복제는 언제나 새 노트 ID다. 결과·해석·서명·검토 상태는 옮기지 않는다.
원본의 최신 제출본(확정본 우선)을 기준으로 하고, 제출본이 없으면 열람 가능한 초안을 쓴다.
"""
from django.db import transaction

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.catalog.experiments import readable
from apps.core.contracts import ActorContext, CommandMeta, NoteDraftView, ResourceRef
from apps.core.errors import ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import date_or_none, get_or_404
from apps.notes.contracts import DraftCreateInput
from apps.notes.models import DraftAttachment, Note, NoteExperiment, NoteRevision, NoteWorkingCopy
from apps.notes.services import (
    _apply_changes, _commit_version, _included_experiments, _readable_draft, _view, create_note, list_attachments, snapshot_of,
)
from apps.notes.submission import can_view_revision
from apps.search.indexing import index_draft

MODES = {"NEW_EXPERIMENT", "FOLLOW_UP"}
# 화면 항목 → 노트 필드. 결과(result_*·interpretation)는 일부러 없다.
ITEMS = {"title": "title", "purpose": "purpose", "body": "body_json", "formulation_description": "formulation_description"}
EXTRA_ITEMS = {"experiments", "attachments"}


def _source(actor, note: Note) -> dict:
    rev_id = note.latest_finalized_revision_id or note.latest_submitted_revision_id
    rev = NoteRevision.objects.filter(id=rev_id).select_related("note").first() if rev_id else None
    if rev and can_view_revision(actor, rev):
        return rev.snapshot_json
    d = _readable_draft(actor, note.id).draft  # 제출본이 없으면 본인(또는 인계받은) 초안만
    return {**snapshot_of(d), "attachments": list_attachments(note), "experiments": _included_experiments(note)}


def _experiment_ids(snap) -> list:
    """포함한 실험 ID(schema 2) 또는 옛 대표 실험(schema 1)."""
    if "experiments" in snap:
        return [e["id"] for e in snap["experiments"]]
    ref = snap.get("primary_experiment")
    return [ref["id"]] if snap.get("primary_experiment_state") == "LINKED" and ref else []


def copy_note(actor: ActorContext, source_note_id, data: dict, meta: CommandMeta) -> NoteDraftView:
    source = get_or_404(Note, source_note_id, "note_id")
    mode = data.get("mode")
    items = data.get("items") if isinstance(data.get("items"), list) else None
    if mode not in MODES:
        raise ValidationFailedError(fields={"mode": "새 실험 복제(NEW_EXPERIMENT) 또는 같은 실험 후속(FOLLOW_UP)을 고르세요."})
    if items is None or set(items) - set(ITEMS) - EXTRA_ITEMS:
        raise ValidationFailedError(fields={"items": "복제할 수 없는 항목이 있습니다(결과·서명·검토 상태는 복제하지 않음)."})
    snap = _source(actor, source)
    authorize(actor, "notes.create", SYSTEM)
    work_date = date_or_none(data.get("work_date"), "work_date")

    changes = {field: snap.get(field) for item, field in ITEMS.items() if item in items and snap.get(field) is not None}
    exp_ids = _experiment_ids(snap) if "experiments" in items or mode == "FOLLOW_UP" else []
    if mode == "FOLLOW_UP" and not exp_ids:
        raise ValidationFailedError(fields={"mode": "원본에 포함한 실험이 없어 같은 실험 후속 기록을 만들 수 없습니다."})
    for eid in exp_ids:  # 복제한 사람이 볼 수 없는 실험은 404
        if readable(actor, eid).status != "SUBMITTED":
            raise ValidationFailedError(fields={"experiments": "제출한 실험만 넣을 수 있습니다."})
    attachments = [a["asset_version_id"] for a in snap.get("attachments", [])] if "attachments" in items else []
    if attachments:
        from apps.assets.services import readable_version

        for av_id in attachments:
            readable_version(actor, av_id)  # 숨긴 원본은 404

    def apply():
        view = create_note(actor, DraftCreateInput(work_date=work_date), meta)
        note = Note.objects.select_related("project").get(id=view.note_id)
        with transaction.atomic():
            d = NoteWorkingCopy.objects.select_for_update().get(note=note)
            if changes:
                _apply_changes(actor, note, d, changes)  # 저장과 같은 규칙으로 검증
                _commit_version(actor, note, d, d.row_version, meta)
            for eid in exp_ids:
                NoteExperiment.objects.get_or_create(note=note, experiment_id=eid, defaults={"added_by_id": actor.user_id})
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
