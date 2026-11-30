"""제출·반려 후 재작성·정정·첨부·개정본 조회 (FR-011). 제출본은 덮어쓰지 않는다."""
from django.db import transaction
from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.services import authorize, role_holders
from apps.core.contracts import ActorContext, CommandMeta, NoteDraftView, ResourceRef, VersionRef
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import payload_hash, run_once
from apps.core.validation import get_or_404
from apps.notes.contracts import SubmitInput
from apps.notes.models import DraftAttachment, Note, NoteRevision, NoteWorkingCopy
from apps.search.indexing import index_draft, index_revision
from apps.mentions.backlinks import post_backlinks
from apps.mentions.services import with_current_labels
from apps.notes import services as s
from apps.notes.services import (
    DraftVersionConflict, _can, _project_ref, _readable_draft, _require_editable, _view, list_attachments, snapshot_of,
)


def _person(user) -> dict:
    return {"id": str(user.id), "display_name": user.display_name}


# ---- 첨부 ----

def add_attachment(actor: ActorContext, note_id, data: dict, meta: CommandMeta) -> NoteDraftView:
    """원본 버전을 고정해 첨부한다. 원본을 볼 수 있는 사람만 붙일 수 있고, 내려받기 권한은 원본 쪽에서 따로 검사한다."""
    from apps.assets.services import readable_version

    note = _readable_draft(actor, note_id)
    _require_editable(actor, note)
    av = readable_version(actor, data.get("asset_version_id"))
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

def _links(note: Note) -> list:
    return list(note.experiment_links.select_related("experiment__project").order_by("added_at"))


def _required_errors(d: NoteWorkingCopy, attachments: list, links: list) -> dict:
    errors = {}
    if not d.title.strip():
        errors["title"] = "제목을 입력하세요."
    if not d.result_summary.strip():
        errors["result_summary"] = "결과 요약을 입력하세요(결과 대기도 상태와 함께 적어요)."
    if not links and not d.no_experiments:
        errors["experiments"] = "실험을 하나 이상 넣거나 ‘실험 없음’을 선택하세요."
    unsubmitted = [l.experiment.code for l in links if l.experiment.status != "SUBMITTED"]  # 방어 검사(A-85)
    if unsubmitted:
        errors["experiments"] = f"제출되지 않은 실험이 들어 있어요: {', '.join(unsubmitted)}. 목록에서 빼세요."
    if any(a["scan_state"] != "CLEAN" for a in attachments):
        errors["attachments"] = "안전 검사를 통과하지 않은 첨부가 있어요."
    if d.base_revision_id and d.note.latest_finalized_revision_id and not d.amendment_reason.strip():
        errors["amendment_reason"] = "정정 사유가 필요해요."
    return errors


def _snapshot(note: Note, d: NoteWorkingCopy, revision_no: int, submitter, attachments: list, links: list) -> dict:
    """UI 렌더링 기준이 되는 고정 스냅샷. 참조 자료는 ID와 함께 당시 표시값을 고정한다."""
    from apps.accounts.models import User

    tv = d.template_version
    author, responsible = User.objects.get(id=note.author_user_id), User.objects.get(id=note.responsible_user_id)
    return {
        **snapshot_of(d),
        "schema": 2, "note_id": str(note.id), "display_number": note.display_number, "revision_no": revision_no,
        "name": s.report_name(d.title, revision_no),
        "project": {"id": str(note.project_id), "code": note.project.code, "name": note.project.name} if note.project_id else None,
        "body_schema_version": d.body_schema_version,
        "template_version": {"id": str(tv.id), "template_id": str(tv.template_id), "version_no": tv.version_no} if tv else None,
        "experiments": [
            {"id": str(l.experiment_id), "code": l.experiment.code, "title": l.experiment.title,
             "project": {"id": str(l.experiment.project_id), "code": l.experiment.project.code, "name": l.experiment.project.name},
             "excerpts": l.excerpts} for l in links],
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
        raise ValidationFailedError(fields={"reviewer_id": "검토자인 활성 사용자를 지정하세요."})
    return reviewer


def submit_note(actor: ActorContext, note_id, data: SubmitInput, meta: CommandMeta) -> VersionRef:
    """버전 확인 → 필수 검사 → 불변 스냅샷·검토 요청·알림을 한 트랜잭션에서 만든다."""
    from apps.accounts.models import User
    from apps.notifications.services import notify
    from apps.reviews.models import ReviewRequest

    note = _readable_draft(actor, note_id)
    if not _can(actor, "notes.submit", note, (note.responsible_user_id,)):
        raise PermissionDeniedError()
    _require_editable(actor, note)
    reviewer = _check_reviewer(note, data.reviewer_id, actor.user_id)
    submitter = User.objects.get(id=actor.user_id)

    def apply():
        locked = Note.objects.select_for_update().get(id=note.id)
        d = NoteWorkingCopy.objects.select_for_update(of=("self",)).select_related("template_version", "note").get(note=locked)
        if locked.workflow_state != "DRAFT" or d.row_version != data.expected_draft_version:
            raise DraftVersionConflict(fields={"current_version": str(d.row_version)})
        attachments = list_attachments(locked)
        links = _links(locked)
        errors = _required_errors(d, attachments, links)
        if errors:
            raise ValidationFailedError("제출에 필요한 항목을 확인하세요.", fields=errors)
        no = (locked.revisions.order_by("-revision_no").values_list("revision_no", flat=True).first() or 0) + 1
        snap = _snapshot(locked, d, no, submitter, attachments, links)
        snap["body_json"] = with_current_labels(actor, snap.get("body_json"))  # 칩의 label = 제출 때 제목(A-218)
        rev = NoteRevision.objects.create(
            note=locked, revision_no=no, base_revision_id=d.base_revision_id, snapshot_json=snap,
            snapshot_hash=payload_hash(snap), submitted_by=submitter, amendment_reason=d.amendment_reason,
        )
        ReviewRequest.objects.create(note_revision=rev, reviewer=reviewer)
        prev = locked.revisions.filter(revision_no=no - 1).values_list("snapshot_json", flat=True).first()
        post_backlinks(actor, "note", str(locked.id), (prev or {}).get("body_json"), snap.get("body_json"), meta)  # D-90
        if Note.objects.filter(id=locked.id, workflow_state="DRAFT").update(
            workflow_state="SUBMITTED", latest_submitted_revision_id=rev.id) != 1:
            raise DraftVersionConflict()
        notify(reviewer.id, "REVIEW_REQUESTED", rev.id)
        index_revision(rev)
        index_draft(locked)
        append_event(actor, "note.submitted", ResourceRef("note", locked.id), meta, after_ref=f"revision:{rev.id}")
        return rev.id, no

    payload = {"v": data.expected_draft_version, "r": str(reviewer.id)}
    r = run_once(actor, "notes.submit", str(note.id), meta, payload, apply)
    return VersionRef(r.resource_id, r.version)


# ---- 반려 후 재작성·정정 ----

def _reopen(actor, note_id, from_state, base_revision_id, meta, action, reason="") -> NoteDraftView:
    note = get_or_404(Note, note_id, "note_id")

    def apply():
        locked = Note.objects.select_for_update().get(id=note.id)
        if locked.workflow_state != from_state or locked.lifecycle_state != "ACTIVE":
            raise StateConflictError("지금 상태에서는 새 작업 초안을 만들 수 없어요.")
        base = base_revision_id(locked)
        if locked.project_id and locked.project.status != "ACTIVE":
            raise StateConflictError("진행 중인 프로젝트에서만 다시 작성할 수 있어요.")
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
    if not _can(actor, "notes.amend", note, (note.responsible_user_id,)):
        raise PermissionDeniedError()
    if str(note.latest_finalized_revision_id) != str(base_revision_id):
        raise StateConflictError("최신 확정본을 기준으로만 정정할 수 있어요.")
    view = _reopen(actor, note_id, "FINALIZED", lambda n: n.latest_finalized_revision_id, meta, "note.amendment_started", reason)
    return view


# ---- 개정본 조회 ----

def can_view_revision(actor: ActorContext, rev: NoteRevision) -> bool:
    return _can(actor, "notes.read", rev.note, (None,))


def review_decisions_by_revision(revisions) -> dict:
    """개정본 ID -> 검토 결정 목록(at 순). 한 번의 조회로 모은다. 이름은 지금 표시명이다(이름 스냅샷 없음)."""
    from apps.reviews.models import ReviewDecision

    out = {r.id: [] for r in revisions}
    for d in ReviewDecision.objects.filter(review_request__note_revision__in=list(out)).select_related("actor", "review_request").order_by("at"):
        out[d.review_request.note_revision_id].append(
            {"decision": d.decision, "actor_id": str(d.actor_id), "actor_name": d.actor.display_name, "at": d.at.isoformat(), "reason": d.reason})
    return out


def review_decisions(rev: NoteRevision) -> list:
    return review_decisions_by_revision([rev])[rev.id]


def _revision_view(rev: NoteRevision, full=True, decisions=None) -> dict:
    review = getattr(rev, "review", None)
    out = {
        "id": str(rev.id), "revision_no": rev.revision_no, "name": s.report_name(rev.snapshot_json.get("title", ""), rev.revision_no),
        "snapshot_hash": rev.snapshot_hash,
        "submitted_at": rev.submitted_at.isoformat(), "submitted_by": str(rev.submitted_by_id),
        "amendment_reason": rev.amendment_reason, "review_status": review.status if review else None,
        "decisions": review_decisions(rev) if decisions is None else decisions,
    }
    if full:
        out["snapshot"] = rev.snapshot_json
    return out


def list_revisions(actor: ActorContext, note_id) -> list:
    note = get_or_404(Note, note_id, "note_id")
    revs = list(note.revisions.order_by("revision_no"))
    if revs and not can_view_revision(actor, revs[-1]):
        raise NotFoundError()
    by = review_decisions_by_revision(revs)
    return [_revision_view(r, full=False, decisions=by[r.id]) for r in revs]


def get_revision(actor: ActorContext, note_id, revision_id) -> dict:
    rev = NoteRevision.objects.filter(id=revision_id, note_id=note_id).select_related("note").first()
    if rev is None or not can_view_revision(actor, rev):
        raise NotFoundError()
    return _revision_view(rev)


def list_reviewers(actor: ActorContext, project_id=None) -> list:
    """제출 화면의 검토자 후보: 활성 Approver 전원(본인 제외, 프로젝트 무관 — project_id는 옛 경로 호환용으로 무시)."""
    from apps.accounts.models import User

    authorize(actor, "notes.create", _project_ref(None))
    ids = role_holders("role.approver")
    return [
        {"id": str(u.id), "login_name": u.login_name, "display_name": u.display_name}
        for u in User.objects.filter(id__in=list(ids), is_active=True).exclude(id=actor.user_id).order_by("login_name")
    ]
