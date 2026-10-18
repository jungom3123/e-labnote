"""제출·반려 후 재작성·정정·첨부·개정본 조회 (FR-011). 제출본은 덮어쓰지 않는다."""
from django.db import transaction
from django.utils import timezone

from apps.accounts.services import verify_reauth
from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, NoteDraftView, ResourceRef, VersionRef
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import payload_hash, run_once
from apps.core.validation import get_or_404
from apps.notes.contracts import STATEMENTS, SubmitInput
from apps.notes.models import DraftAttachment, Note, NoteRevision, NoteWorkingCopy
from apps.search.indexing import index_draft, index_revision
from apps.notes.services import (
    DraftVersionConflict, _can, _project_ref, _readable_draft, _require_editable, _view, list_attachments, snapshot_of,
)


def _person(user) -> dict:
    return {"id": str(user.id), "display_name": user.display_name}


# ---- 첨부 ----

def add_attachment(actor: ActorContext, note_id, data: dict, meta: CommandMeta) -> NoteDraftView:
    """원본 버전을 고정해 첨부한다. 원본을 볼 수 있는 사람만 붙일 수 있고, 내려받기 권한은 원본 쪽에서 따로 검사한다."""
    from apps.assets.models import AssetVersion

    note = _readable_draft(actor, note_id)
    _require_editable(actor, note)
    av = get_or_404(AssetVersion, data.get("asset_version_id"), "asset_version_id")
    authorize(actor, "assets.read", ResourceRef("collection", av.asset.collection_id))
    caption = str(data.get("caption") or "").strip()[:300]

    def apply():
        att, _ = DraftAttachment.objects.get_or_create(note=note, asset_version=av, defaults={"caption": caption, "added_by_id": actor.user_id})
        append_event(actor, "note.attachment_added", ResourceRef("note", note.id), meta, after_ref=f"asset_version:{av.id}")
        index_draft(note)
        return att.id, 0

    run_once(actor, "notes.attach", str(note.id), meta, {"av": str(av.id), "c": caption}, apply)
    return _view(note, note.draft)


def remove_attachment(actor: ActorContext, note_id, attachment_id, meta: CommandMeta) -> None:
    """초안에서 연결만 뺀다. 원본 파일·다른 기록의 참조는 그대로다."""
    note = _readable_draft(actor, note_id)
    _require_editable(actor, note)
    att = DraftAttachment.objects.filter(id=attachment_id, note=note).first()
    if att is None:
        raise NotFoundError()
    with transaction.atomic():
        DraftAttachment.objects.filter(id=att.id).delete()
        append_event(actor, "note.attachment_removed", ResourceRef("note", note.id), meta, after_ref=f"asset_version:{att.asset_version_id}")
        index_draft(note)


# ---- 제출 ----

def _required_errors(d: NoteWorkingCopy, attachments: list) -> dict:
    errors = {}
    if not d.title.strip():
        errors["title"] = "제목을 입력하세요."
    if not d.result_summary.strip():
        errors["result_summary"] = "결과 요약을 입력하세요(결과 대기도 상태와 함께 적습니다)."
    if d.primary_experiment_state == "UNSET":
        errors["primary_experiment_state"] = "실험번호를 연결하거나 ‘없음’을 선택하세요."
    if d.primary_formulation_state == "UNSET":
        errors["primary_formulation_state"] = "배합번호를 연결하거나 ‘없음’을 선택하세요."
    if any(a["scan_state"] != "CLEAN" for a in attachments):
        errors["attachments"] = "안전 검사를 통과하지 않은 첨부가 있습니다."
    if d.base_revision_id and d.note.latest_finalized_revision_id and not d.amendment_reason.strip():
        errors["amendment_reason"] = "정정 사유가 필요합니다."
    return errors


def _snapshot(note: Note, d: NoteWorkingCopy, revision_no: int, submitter, attachments: list) -> dict:
    """UI 렌더링 기준이 되는 고정 스냅샷. 참조 자료는 ID와 함께 당시 표시값을 고정한다."""
    from apps.accounts.models import User

    e, fv, tv = d.primary_experiment, d.primary_formulation_version, d.template_version
    author, responsible = User.objects.get(id=note.author_user_id), User.objects.get(id=note.responsible_user_id)
    return {
        **snapshot_of(d),
        "schema": 1, "note_id": str(note.id), "display_number": note.display_number, "revision_no": revision_no,
        "project": {"id": str(note.project_id), "code": note.project.code, "name": note.project.name},
        "body_schema_version": d.body_schema_version,
        "template_version": {"id": str(tv.id), "template_id": str(tv.template_id), "version_no": tv.version_no} if tv else None,
        "primary_experiment": {"id": str(e.id), "code": e.code, "title": e.title} if e else None,
        "primary_formulation": {
            "id": str(fv.id), "formulation_id": str(fv.formulation_id), "code": fv.formulation.code,
            "name": fv.formulation.name, "version_no": fv.version_no, "registration_status": fv.registration_status,
        } if fv else None,
        "attachments": [{k: a[k] for k in ("asset_version_id", "asset_id", "filename", "sha256", "byte_size", "caption")} for a in attachments],
        "author": _person(author), "responsible": _person(responsible), "submitted_by": _person(submitter),
        "handed_over": submitter.id != author.id,  # ‘인계 후 제출’ 표시
        "amendment_reason": d.amendment_reason, "base_revision_id": str(d.base_revision_id) if d.base_revision_id else None,
    }


def _check_reviewer(note: Note, reviewer_id, submitter_id):
    from apps.accounts.models import User
    from apps.core.contracts import ActorContext as AC, SessionMode

    reviewer = User.objects.filter(id=reviewer_id, is_active=True).first()
    if reviewer is None or reviewer.id in (note.author_user_id, note.responsible_user_id, submitter_id):
        raise ValidationFailedError(fields={"reviewer_id": "작성자·제출자가 아닌 활성 검토자를 지정하세요(자기 검토 금지)."})
    try:
        authorize(AC(reviewer.id, "", SessionMode.WORKSPACE, reviewer.authz_epoch), "notes.review", _project_ref(note))
    except PermissionDeniedError:
        raise ValidationFailedError(fields={"reviewer_id": "이 프로젝트의 검토 권한이 있는 사용자를 지정하세요."})
    return reviewer


def submit_note(actor: ActorContext, note_id, data: SubmitInput, meta: CommandMeta) -> VersionRef:
    """버전 확인 → 필수 검사 → 불변 스냅샷·작성자 확인 서명·검토 요청·알림을 한 트랜잭션에서 만든다."""
    from apps.accounts.models import User
    from apps.notifications.services import notify
    from apps.reviews.models import InternalAttestation, ReviewRequest

    note = _readable_draft(actor, note_id)
    if not _can(actor, "notes.submit", note, (note.responsible_user_id,)):
        raise PermissionDeniedError()
    _require_editable(actor, note)
    if data.statement_version not in STATEMENTS or not data.statement_version.startswith("submit-"):
        raise ValidationFailedError(fields={"statement_version": "현재 제출 확인 문구 버전이 아닙니다."})
    auth_event_id = verify_reauth(actor, data.auth_event_id)
    reviewer = _check_reviewer(note, data.reviewer_id, actor.user_id)
    submitter = User.objects.get(id=actor.user_id)

    def apply():
        locked = Note.objects.select_for_update().select_related("project").get(id=note.id)
        d = NoteWorkingCopy.objects.select_for_update(of=("self",)).select_related(
            "primary_experiment", "primary_formulation_version__formulation", "template_version", "note").get(note=locked)
        if locked.workflow_state != "DRAFT" or d.row_version != data.expected_draft_version:
            raise DraftVersionConflict(fields={"current_version": str(d.row_version)})
        attachments = list_attachments(locked)
        errors = _required_errors(d, attachments)
        if errors:
            raise ValidationFailedError("제출에 필요한 항목을 확인하세요.", fields=errors)
        no = (locked.revisions.order_by("-revision_no").values_list("revision_no", flat=True).first() or 0) + 1
        snap = _snapshot(locked, d, no, submitter, attachments)
        rev = NoteRevision.objects.create(
            note=locked, revision_no=no, base_revision_id=d.base_revision_id, snapshot_json=snap,
            snapshot_hash=payload_hash(snap), submitted_by=submitter, amendment_reason=d.amendment_reason,
        )
        InternalAttestation.objects.create(
            note_revision=rev, content_hash=rev.snapshot_hash, actor=submitter, actor_name_snapshot=submitter.display_name,
            kind="AUTHOR_SUBMIT", statement_version=data.statement_version, auth_event_id=auth_event_id,
        )
        ReviewRequest.objects.create(note_revision=rev, reviewer=reviewer)
        if Note.objects.filter(id=locked.id, workflow_state="DRAFT").update(
            workflow_state="SUBMITTED", latest_submitted_revision_id=rev.id) != 1:
            raise DraftVersionConflict()
        notify(reviewer.id, "REVIEW_REQUESTED", rev.id)
        index_revision(rev)
        index_draft(locked)
        append_event(actor, "note.submitted", ResourceRef("note", locked.id), meta, after_ref=f"revision:{rev.id}")
        return rev.id, no

    payload = {"v": data.expected_draft_version, "r": str(reviewer.id), "s": data.statement_version}
    r = run_once(actor, "notes.submit", str(note.id), meta, payload, apply)
    return VersionRef(r.resource_id, r.version)


# ---- 반려 후 재작성·정정 ----

def _reopen(actor, note_id, from_state, base_revision_id, meta, action, reason="") -> NoteDraftView:
    note = get_or_404(Note, note_id, "note_id")

    def apply():
        locked = Note.objects.select_for_update().get(id=note.id)
        if locked.workflow_state != from_state or locked.lifecycle_state != "ACTIVE":
            raise StateConflictError("지금 상태에서는 새 작업 초안을 만들 수 없습니다.")
        base = base_revision_id(locked)
        if locked.project.status != "ACTIVE":
            raise StateConflictError("진행 중인 프로젝트에서만 다시 작성할 수 있습니다.")
        d = NoteWorkingCopy.objects.select_for_update().get(note=locked)
        NoteWorkingCopy.objects.filter(pk=d.pk).update(
            base_revision_id=base, amendment_reason=reason, row_version=d.row_version + 1, updated_by_id=actor.user_id,
            updated_at=timezone.now(),
        )
        Note.objects.filter(id=locked.id).update(workflow_state="DRAFT")
        index_draft(locked)
        append_event(actor, action, ResourceRef("note", locked.id), meta, before_ref=f"revision:{base}")
        return locked.id, d.row_version + 1

    run_once(actor, action, str(note.id), meta, {"from": from_state, "reason": reason}, apply)
    fresh = Note.objects.select_related("project").get(id=note.id)
    return _view(fresh, fresh.draft)


def resume_returned(actor: ActorContext, note_id, meta: CommandMeta) -> NoteDraftView:
    """반려된 개정본 내용(작업 초안에 그대로 남아 있음)으로 다시 작성한다."""
    note = _readable_draft(actor, note_id)
    if not _can(actor, "notes.edit", note, (note.responsible_user_id,)):
        raise PermissionDeniedError()
    return _reopen(actor, note_id, "RETURNED", lambda n: n.latest_submitted_revision_id, meta, "note.resumed")


def start_amendment(actor: ActorContext, note_id, base_revision_id, meta: CommandMeta) -> NoteDraftView:
    """확정본 정정: 사유를 받아 새 작업 초안을 연다. 기존 확정본 포인터는 새 승인 전까지 그대로다."""
    reason = (meta.reason or "").strip()
    if not reason:
        raise ValidationFailedError(fields={"reason": "정정 사유를 입력하세요."})
    note = get_or_404(Note, note_id, "note_id")
    authorize(actor, "notes.amend", _project_ref(note))
    if str(note.latest_finalized_revision_id) != str(base_revision_id):
        raise StateConflictError("최신 확정본을 기준으로만 정정할 수 있습니다.")
    view = _reopen(actor, note_id, "FINALIZED", lambda n: n.latest_finalized_revision_id, meta, "note.amendment_started", reason)
    return view


# ---- 개정본 조회 ----

def can_view_revision(actor: ActorContext, rev: NoteRevision) -> bool:
    note = rev.note
    if _can(actor, "notes.read", note, (None,)):
        return True
    if _can(actor, "notes.draft.read", note, (note.responsible_user_id, note.author_user_id)):
        return True
    review = getattr(rev, "review", None)
    return bool(review and review.reviewer_id == actor.user_id and _can(actor, "notes.review", note, (None,)))


RESTRICTED_NAME = "접근 제한 원본"


def redact_snapshot(actor: ActorContext, snapshot: dict) -> dict:
    """원본 묶음 열람 권한이 없는 첨부의 파일명을 가린다(원본 보존 ≠ 공개). 지문·캡션은 노트 기록의 일부로 둔다."""
    from apps.assets.models import AssetVersion

    out = dict(snapshot)
    atts = []
    for a in snapshot.get("attachments", []):
        av = AssetVersion.objects.filter(id=a["asset_version_id"]).select_related("asset").first()
        readable = av is not None and _can_collection(actor, "assets.read", av.asset.collection_id)
        # 볼 수 있는 첨부는 원래 값 그대로 둔다(스냅샷 지문과 일치)
        atts.append(a if readable else {**a, "filename": RESTRICTED_NAME, "restricted": True})
    out["attachments"] = atts
    return out


def _can_collection(actor, action, collection_id) -> bool:
    try:
        authorize(actor, action, ResourceRef("collection", collection_id))
        return True
    except PermissionDeniedError:
        return False


def _revision_view(rev: NoteRevision, full=True, actor=None) -> dict:
    review = getattr(rev, "review", None)
    out = {
        "id": str(rev.id), "revision_no": rev.revision_no, "snapshot_hash": rev.snapshot_hash,
        "submitted_at": rev.submitted_at.isoformat(), "submitted_by": str(rev.submitted_by_id),
        "amendment_reason": rev.amendment_reason, "review_status": review.status if review else None,
        "attestations": [
            {"kind": a.kind, "actor_name": a.actor_name_snapshot, "statement": STATEMENTS.get(a.statement_version),
             "statement_version": a.statement_version, "content_hash": a.content_hash, "occurred_at": a.occurred_at.isoformat()}
            for a in rev.attestations.order_by("occurred_at")
        ],
    }
    if full:
        out["snapshot"] = redact_snapshot(actor, rev.snapshot_json) if actor else rev.snapshot_json
    return out


def list_revisions(actor: ActorContext, note_id) -> list:
    note = get_or_404(Note, note_id, "note_id")
    revs = list(note.revisions.order_by("revision_no"))
    if revs and not can_view_revision(actor, revs[-1]):
        raise NotFoundError()
    return [_revision_view(r, full=False) for r in revs]


def get_revision(actor: ActorContext, note_id, revision_id) -> dict:
    rev = NoteRevision.objects.filter(id=revision_id, note_id=note_id).select_related("note").first()
    if rev is None or not can_view_revision(actor, rev):
        raise NotFoundError()
    return _revision_view(rev, actor=actor)


def list_reviewers(actor: ActorContext, project_id) -> list:
    """제출 화면의 검토자 후보: 이 프로젝트 검토 권한이 있는 활성 사용자(본인 제외)."""
    from apps.accounts.models import User
    from apps.authorization.models import PermissionGrant

    authorize(actor, "notes.create", ResourceRef("project", project_id))
    ids = PermissionGrant.objects.filter(action="notes.review", scope_type="PROJECT", scope_id=project_id).values_list("user_id", flat=True)
    return [
        {"id": str(u.id), "login_name": u.login_name, "display_name": u.display_name}
        for u in User.objects.filter(id__in=list(ids), is_active=True).exclude(id=actor.user_id).order_by("login_name")
    ]
