"""검토함·승인·반려 (FR-011, FR-020). 검토자가 연 정확한 개정본에 대해서만 1회 결정한다."""
from django.utils import timezone

from apps.accounts.services import verify_reauth
from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.notes.contracts import STATEMENTS
from apps.notes.models import Note
from apps.notes.services import _project_ref, report_name
from apps.reviews.contracts import ReviewDecisionInput
from apps.reviews.models import InternalAttestation, ReviewDecision, ReviewRequest
from apps.search.indexing import index_revision


def _can_review(actor: ActorContext, review: ReviewRequest) -> bool:
    if review.reviewer_id != actor.user_id:
        return False
    try:
        authorize(actor, "notes.review", _project_ref(review.note_revision.note))
        return True
    except PermissionDeniedError:
        return False


def list_my_reviews(actor: ActorContext) -> list:
    """나에게 지정된 열린 요청. 권한이 사라진 프로젝트의 요청은 제목과 함께 숨긴다."""
    out = []
    for r in ReviewRequest.objects.filter(reviewer_id=actor.user_id, status="OPEN").select_related("note_revision__note").order_by("requested_at"):
        if not _can_review(actor, r):
            continue
        rev = r.note_revision
        out.append({
            "id": str(r.id), "row_version": r.row_version, "requested_at": r.requested_at.isoformat(),
            "note_id": str(rev.note_id), "display_number": rev.note.display_number, "revision_id": str(rev.id),
            "revision_no": rev.revision_no, "title": rev.snapshot_json.get("title", ""),
            "project_code": (rev.snapshot_json.get("project") or {}).get("code", ""),
            "name": report_name(rev.snapshot_json.get("title", ""), rev.revision_no), "submitted_by": rev.snapshot_json["submitted_by"]["display_name"],
        })
    return out


def get_review(actor: ActorContext, review_id) -> dict:
    from apps.notes.submission import _revision_view

    r = ReviewRequest.objects.filter(id=review_id).select_related("note_revision__note").first()
    if r is None or not _can_review(actor, r):
        raise NotFoundError()
    return {"id": str(r.id), "status": r.status, "row_version": r.row_version, "statement": STATEMENTS["review-v1"],
            "statement_version": "review-v1", "revision": _revision_view(r.note_revision)}


def decide_review(actor: ActorContext, review_id, data: ReviewDecisionInput, meta: CommandMeta) -> MutationResult:
    from apps.accounts.models import User
    from apps.notifications.services import notify

    review = ReviewRequest.objects.filter(id=review_id).select_related("note_revision__note__project").first()
    if review is None or not _can_review(actor, review):
        raise NotFoundError()
    rev, note = review.note_revision, review.note_revision.note
    if actor.user_id in (note.author_user_id, note.responsible_user_id, rev.submitted_by_id):
        raise PermissionDeniedError("자기 기록은 검토할 수 없습니다.")
    if data.decision not in ("APPROVE", "RETURN"):
        raise ValidationFailedError(fields={"decision": "APPROVE 또는 RETURN"})
    reason = (data.reason or "").strip()
    if data.decision == "RETURN" and not reason:
        raise ValidationFailedError(fields={"reason": "반려 사유를 입력하세요."})
    if str(data.target_revision_id) != str(rev.id):
        raise StateConflictError("검토 대상 버전이 바뀌었습니다. 다시 열어 확인하세요.")
    if note.project_id and note.project.status == "ARCHIVED":
        raise StateConflictError("보관된 프로젝트의 검토는 처리할 수 없습니다.")
    auth_event_id = verify_reauth(actor, data.auth_event_id) if data.decision == "APPROVE" else None
    reviewer = User.objects.get(id=actor.user_id)

    def apply():
        locked = ReviewRequest.objects.select_for_update().get(id=review.id)
        if locked.status != "OPEN" or locked.row_version != data.expected_review_version:
            raise StateConflictError("이미 처리됐거나 다시 열어야 하는 검토 요청입니다.")
        new_status = "APPROVED" if data.decision == "APPROVE" else "RETURNED"
        if ReviewRequest.objects.filter(id=locked.id, status="OPEN", row_version=locked.row_version).update(
            status=new_status, row_version=locked.row_version + 1, decided_at=timezone.now()) != 1:
            raise StateConflictError("이미 처리된 검토 요청입니다.")
        ReviewDecision.objects.create(review_request=locked, decision=data.decision, reason=reason, actor=reviewer)
        if data.decision == "APPROVE":
            InternalAttestation.objects.create(
                note_revision=rev, content_hash=rev.snapshot_hash, actor=reviewer, actor_name_snapshot=reviewer.display_name,
                kind="REVIEW_APPROVE", statement_version="review-v1", auth_event_id=auth_event_id,
            )
            moved = Note.objects.filter(id=note.id, workflow_state="SUBMITTED", latest_submitted_revision_id=rev.id).update(
                workflow_state="FINALIZED", latest_finalized_revision_id=rev.id)
        else:
            moved = Note.objects.filter(id=note.id, workflow_state="SUBMITTED", latest_submitted_revision_id=rev.id).update(
                workflow_state="RETURNED")
        if moved != 1:
            raise StateConflictError("노트 상태가 바뀌었습니다.")
        notify(note.responsible_user_id, f"REVIEW_{new_status}", rev.id)
        index_revision(rev)
        action = "review.approved" if data.decision == "APPROVE" else "review.returned"
        append_event(actor, action, ResourceRef("note_revision", rev.id), CommandMeta(meta.request_id, meta.idempotency_key, reason or None))
        return locked.id, locked.row_version + 1

    payload = {"v": data.expected_review_version, "t": str(data.target_revision_id), "d": data.decision, "r": reason}
    return run_once(actor, "reviews.decide", str(review.id), meta, payload, apply)


def has_open_reviews(project_id) -> bool:
    return ReviewRequest.objects.filter(status="OPEN", note_revision__note__project_id=project_id).exists()
