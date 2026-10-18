"""권한 기반 내보내기 (FR-016). 요청 시 대상 개정본을 고정하고, 생성·내려받기 때 현재 권한을 다시 검사한다."""
import datetime as dt

from django.db import transaction
from django.http import FileResponse
from django.utils import timezone

from apps.assets import storage
from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, JobRef, ResourceRef
from apps.core.errors import DomainError, NotFoundError, PermissionDeniedError, ValidationFailedError
from apps.core.validation import get_or_404
from apps.exports.contracts import ExportInput
from apps.exports.models import ExportJob
from apps.jobs.services import enqueue
from apps.notes.models import Note, NoteRevision
from apps.notes.services import can_view_revision
from apps.projects.models import Project

EXPIRY = dt.timedelta(days=7)


class ExportNotReadyError(DomainError):
    status, code, message = 409, "EXPORT_NOT_READY", "내보내기가 아직 준비되지 않았거나 만료되었습니다."


def _authorize_scope(actor, project_id, mode) -> None:
    authorize(actor, "exports.create", ResourceRef("project", project_id))
    if mode == "ARCHIVE":
        authorize(actor, "exports.archive_all", SYSTEM)


def _fixed_revisions(notes, include_history: bool) -> list:
    """노트별로 대상 개정본을 고른다: 이력 포함이면 전체, 아니면 확정본(없으면 최신 제출본)."""
    ids = []
    for note in notes:
        if include_history:
            ids += list(note.revisions.order_by("revision_no").values_list("id", flat=True))
        elif note.latest_finalized_revision_id or note.latest_submitted_revision_id:
            ids.append(note.latest_finalized_revision_id or note.latest_submitted_revision_id)
    return ids


def create_export(actor: ActorContext, data: ExportInput, meta: CommandMeta) -> JobRef:
    if data.mode not in ("GENERAL", "ARCHIVE"):
        raise ValidationFailedError(fields={"mode": "GENERAL 또는 ARCHIVE"})
    if data.scope_type == "NOTE":
        note = get_or_404(Note, data.scope_id, "scope_id")
        project_id, notes = note.project_id, [note]
    elif data.scope_type == "PROJECT":
        project_id = get_or_404(Project, data.scope_id, "scope_id").id
        notes = list(Note.objects.filter(project_id=project_id).exclude(lifecycle_state="VOID").order_by("seq"))
    else:
        raise ValidationFailedError(fields={"scope_type": "NOTE 또는 PROJECT"})
    _authorize_scope(actor, project_id, data.mode)
    revisions = [r for r in NoteRevision.objects.filter(id__in=_fixed_revisions(notes, data.include_history)).select_related("note")
                 if can_view_revision(actor, r)]
    if not revisions:
        raise ValidationFailedError(fields={"scope_id": "내보낼 수 있는 제출 버전이 없습니다."})
    with transaction.atomic():
        job = ExportJob.objects.create(
            requester_id=actor.user_id, scope_type=data.scope_type, scope_id=data.scope_id, project_id=project_id,
            mode=data.mode, include_attachments=data.include_attachments, include_history=data.include_history,
            fixed_revision_ids=[str(r.id) for r in revisions],
        )
        enqueue("export.build", {"export_id": str(job.id)}, unique_key=f"export:{job.id}")
        append_event(actor, "export.created", ResourceRef("export", job.id), meta, after_ref=f"{data.scope_type}:{data.scope_id}")
    return JobRef(job.id, job.status)


def _mine(actor, export_id) -> ExportJob:
    job = ExportJob.objects.filter(id=export_id, requester_id=actor.user_id).first()
    if job is None:
        raise NotFoundError()
    return job


def get_export(actor: ActorContext, export_id) -> dict:
    job = _mine(actor, export_id)
    return {
        "id": str(job.id), "status": job.status, "mode": job.mode, "scope_type": job.scope_type, "scope_id": str(job.scope_id),
        "complete": job.complete, "restrictions": job.restriction_manifest, "package_hash": job.package_hash,
        "error_code": job.error_code, "revision_count": len(job.fixed_revision_ids),
        "created_at": job.created_at.isoformat(), "expires_at": job.expires_at.isoformat() if job.expires_at else None,
        # 제한 항목이 있으면 완전본으로 표시하지 않는다
        "label": "보존용 전체 내보내기" if job.mode == "ARCHIVE" else ("일반 내보내기" if job.complete else "제한된 내보내기"),
    }


def download_export(actor: ActorContext, export_id):
    job = _mine(actor, export_id)
    if job.status != "SUCCEEDED" or (job.expires_at and job.expires_at < timezone.now()):
        raise ExportNotReadyError()
    _authorize_scope(actor, job.project_id, job.mode)  # 다운로드 직전 현재 정책 확인
    if job.mode == "GENERAL":
        for rev in NoteRevision.objects.filter(id__in=job.fixed_revision_ids).select_related("note"):
            if not can_view_revision(actor, rev):
                raise PermissionDeniedError("포함된 기록의 열람 권한이 회수되었습니다.")
    append_event(actor, "export.downloaded", ResourceRef("export", job.id), CommandMeta("download", ""))
    res = FileResponse(storage.open_stream(job.package_key), as_attachment=True, filename=f"eln-export-{job.id}.zip",
                       content_type="application/zip")
    res["X-Content-Type-Options"] = "nosniff"
    res["Cache-Control"] = "private, no-store"
    return res
