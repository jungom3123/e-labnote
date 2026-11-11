"""T09 — FR-011, FR-020, NFR-003 / AT-027, AT-028, AT-030, AT-031, AT-032, AT-050."""
import datetime as dt
import io

import pytest
from django.utils import timezone

from tests import files
from tests.conftest import TEST_PASSWORD, actor_for, meta

pytestmark = pytest.mark.django_db


def notes():
    from apps.notes import services

    return services


def reviews():
    from apps.reviews import services

    return services


def grant(user, project, *actions):
    """옛 기능 코드 목록을 역할로 옮긴다: 작성 계열 → Author(프로젝트), notes.review → Approver(시스템)."""
    from apps.authorization.models import PermissionGrant

    if {"notes.create", "notes.edit", "notes.submit", "notes.amend"} & set(actions):
        PermissionGrant.objects.get_or_create(user=user, action="role.author", scope_type="SYSTEM", ownership="ANY")
    if "notes.review" in actions:  # Author와 Approver는 배타 — 검토 권한을 주면 Author를 뗀다
        PermissionGrant.objects.filter(user=user, action="role.author").delete()
        PermissionGrant.objects.get_or_create(user=user, action="role.approver", scope_type="SYSTEM", ownership="ANY")


def both_roles(user):
    from apps.authorization.models import PermissionGrant

    PermissionGrant.objects.get_or_create(user=user, action="role.approver", scope_type="SYSTEM", ownership="ANY")


def reauth(user):
    from apps.accounts.services import reauthenticate

    return reauthenticate(actor_for(user), TEST_PASSWORD, meta())


@pytest.fixture
def world(make_user, settings, tmp_path):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None
    admin = make_user("admin", admin=True)
    project = create_project(actor_for(admin), ProjectInput("P-1", "합성"), meta())
    writer, reviewer = make_user("writer"), make_user("reviewer")
    grant(writer, project, "notes.read", "notes.create", "notes.edit", "notes.submit", "notes.draft.read", "notes.amend")
    grant(reviewer, project, "notes.read", "notes.review")
    return type("W", (), {"admin": admin, "project": project, "writer": writer, "reviewer": reviewer})


def complete_draft(world, experiments=(), legacy_project=None, **extra):
    """제목·결과 요약을 채운 초안. experiments가 없으면 '실험 없음'(no_experiments)으로 둔다(T32)."""
    from apps.notes.contracts import DraftCreateInput

    w = actor_for(world.writer)
    v = notes().create_note(w, DraftCreateInput(work_date=dt.date(2026, 10, 18)), meta())
    if legacy_project:
        as_legacy_note(v.note_id, legacy_project)
    changes = {"title": "업무 결과 기록", "result_summary": "자료 정리 결과를 기록함", "result_status": "DONE", **extra}
    if not experiments:
        changes["no_experiments"] = True
    v = notes().save_draft(w, v.note_id, changes, v.etag, meta())
    for eid in experiments:
        from apps.notes.excerpts import add_excerpt

        v = add_excerpt(w, v.note_id, {"expected_draft_version": v.draft_version, "experiment_id": str(eid), "parts": []}, meta())
    return v


def notes_number(view):
    from apps.notes.models import Note

    return Note.objects.get(id=view.note_id).display_number


def as_legacy_note(note_id, project_id):
    """옛 노트처럼 프로젝트에 묶고 `약어-0001` 번호를 준다(프로젝트 규칙·번호 시험용)."""
    from apps.notes.models import Note
    from apps.projects.models import Project

    seq = Note.objects.filter(project_id=project_id).count() + 1
    code = Project.objects.get(id=project_id).code
    Note.objects.filter(id=note_id).update(project_id=project_id, seq=seq, display_number=f"{code}-{seq:04d}")


def submit(world, view, reviewer=None, auth=None, version=None, statement="submit-v1", user=None):
    from apps.notes.contracts import SubmitInput

    user = user or world.writer
    data = SubmitInput(
        expected_draft_version=view.draft_version if version is None else version,
        reviewer_id=(reviewer or world.reviewer).id,
        auth_event_id=auth if auth is not None else reauth(user),
        statement_version=statement,
    )
    return notes().submit_note(actor_for(user), view.note_id, data, meta())


def decide(world, review_id, revision_id, decision="APPROVE", reason="", version=0, user=None, auth=None):
    from apps.reviews.contracts import ReviewDecisionInput

    user = user or world.reviewer
    data = ReviewDecisionInput(
        expected_review_version=version, target_revision_id=revision_id, decision=decision, reason=reason,
        auth_event_id=auth if auth is not None else (reauth(user) if decision == "APPROVE" else None),
    )
    return reviews().decide_review(actor_for(user), review_id, data, meta())


def open_review(revision_id):
    from apps.reviews.models import ReviewRequest

    return ReviewRequest.objects.get(note_revision_id=revision_id)


# ---- 제출 필수 검사 ----

def test_unset_numbers_and_blank_fields_block_submission(world):
    from apps.core.errors import ValidationFailedError
    from apps.notes.contracts import DraftCreateInput

    w = actor_for(world.writer)
    v = notes().create_note(w, DraftCreateInput(), meta())
    v = notes().save_draft(w, v.note_id, {"title": "  ", "result_summary": " "}, v.etag, meta())
    with pytest.raises(ValidationFailedError) as e:
        submit(world, v)
    assert {"title", "result_summary", "experiments"} <= set(e.value.fields)


def test_explicit_none_and_common_project_can_be_submitted(world):
    """AT-014: 공통 업무·번호 없음·결과 대기(측정값 0 강제 없음)."""
    from apps.projects.models import Project

    common = Project.objects.get(is_common=True)
    grant(world.writer, common.id, "notes.create", "notes.edit", "notes.submit", "notes.draft.read")
    grant(world.reviewer, common.id, "notes.review", "notes.read")
    world.project = common.id
    v = complete_draft(world, result_status="WAITING", result_summary="결과 대기 — 측정 예정")
    rev = submit(world, v)
    assert rev.version == 1


def test_submission_creates_immutable_snapshot_with_hash_and_attestation(world):
    from apps.notes.models import Note, NoteRevision
    from apps.reviews.models import InternalAttestation

    v = complete_draft(world)
    rev = submit(world, v)
    r = NoteRevision.objects.get(id=rev.id)
    assert r.revision_no == 1 and r.snapshot_json["title"] == "업무 결과 기록"
    assert r.snapshot_json["display_number"] == Note.objects.get(id=v.note_id).display_number and r.snapshot_json["project"] is None and r.snapshot_json["submitted_by"]["id"] == str(world.writer.id)
    from apps.core.idempotency import payload_hash

    assert r.snapshot_hash == payload_hash(r.snapshot_json)
    att = InternalAttestation.objects.get(note_revision=r, kind="AUTHOR_SUBMIT")
    assert (att.actor_id, att.content_hash, att.statement_version) == (world.writer.id, r.snapshot_hash, "submit-v1")
    assert att.actor_name_snapshot == "합성 사용자"
    note = Note.objects.get(id=v.note_id)
    assert note.workflow_state == "SUBMITTED" and note.latest_submitted_revision_id == r.id
    r.snapshot_json["title"] = "변조"
    with pytest.raises(PermissionError):
        r.save()
    with pytest.raises(PermissionError):
        att.delete()


def test_stale_draft_version_is_rejected(world):
    from apps.core.errors import DomainError

    v = complete_draft(world)
    with pytest.raises(DomainError) as e:
        submit(world, v, version=v.draft_version - 1)
    assert (e.value.status, e.value.code) == (409, "DRAFT_VERSION_CONFLICT")


def test_reauthentication_is_required_and_expires(world):
    from apps.accounts.models import AuthenticationEvent
    from apps.core.errors import DomainError

    v = complete_draft(world)
    with pytest.raises(DomainError) as e:
        submit(world, v, auth="00000000-0000-0000-0000-000000000000")
    assert e.value.code == "REAUTH_REQUIRED"
    old = reauth(world.writer)
    AuthenticationEvent.objects.filter(id=old).update(occurred_at=timezone.now() - dt.timedelta(minutes=6))
    with pytest.raises(DomainError) as e:
        submit(world, v, auth=old)
    assert e.value.code == "REAUTH_REQUIRED"
    other_users = reauth(world.reviewer)
    with pytest.raises(DomainError) as e:
        submit(world, v, auth=other_users)
    assert e.value.code == "REAUTH_REQUIRED"


def test_wrong_password_does_not_issue_reauth(world):
    from apps.accounts.services import reauthenticate
    from apps.core.errors import DomainError

    with pytest.raises(DomainError) as e:
        reauthenticate(actor_for(world.writer), "wrong", meta())
    assert e.value.code == "AUTHENTICATION_FAILED"


def test_reviewer_must_be_other_user_with_review_grant(world, make_user):
    from apps.core.errors import ValidationFailedError

    v = complete_draft(world)
    both_roles(world.writer)  # 방어선 시험: 운영에서는 Author와 Approver가 배타라 만들어지지 않는 상태
    for bad in (world.writer, make_user("nobody")):
        with pytest.raises(ValidationFailedError) as e:
            submit(world, v, reviewer=bad)
        assert "reviewer_id" in e.value.fields


def test_unknown_statement_version_rejected(world):
    from apps.core.errors import ValidationFailedError

    v = complete_draft(world)
    with pytest.raises(ValidationFailedError):
        submit(world, v, statement="submit-v0")


def _attach(world, v, name, data, work=True):
    from apps.assets.contracts import UploadInput
    from apps.assets import services as assets
    from apps.catalog.services import create_collection
    from apps.jobs.worker import run_until_idle

    w = actor_for(world.writer)
    coll = create_collection(w, {"scope": "PERSONAL", "name": "내 원본"}, meta())
    uid = assets.begin_upload(w, UploadInput(coll, name, len(data)), meta())
    assets.write_upload_content(w, uid, io.BytesIO(data))
    assets.complete_upload(w, uid, meta())
    if work:
        run_until_idle()
    res = assets.upload_result(w, uid)
    return notes().add_attachment(w, v.note_id, {"asset_version_id": res["version_id"], "caption": "측정 원본"}, meta()), res


def test_unscanned_or_quarantined_attachment_blocks_submission(world):
    from apps.core.errors import ValidationFailedError

    v = complete_draft(world)
    v, _ = _attach(world, v, "a.txt", b"pending scan", work=False)
    with pytest.raises(ValidationFailedError) as e:
        submit(world, v)
    assert "attachments" in e.value.fields


def test_attachment_version_is_pinned_in_snapshot(world):
    from apps.assets.contracts import UploadInput
    from apps.assets import services as assets
    from apps.notes.models import NoteRevision

    v = complete_draft(world)
    v, res = _attach(world, v, "a.txt", b"first bytes")
    rev = submit(world, v)
    att = NoteRevision.objects.get(id=rev.id).snapshot_json["attachments"][0]
    assert att["asset_version_id"] == res["version_id"] and att["caption"] == "측정 원본"
    # 새 파일 버전을 올려도 제출본이 가리키는 바이트·해시는 그대로다 (AT-027)
    w = actor_for(world.writer)
    uid = assets.begin_upload(w, UploadInput(None, "a.txt", 6, res["asset_id"]), meta())
    assets.write_upload_content(w, uid, io.BytesIO(b"second"))
    assets.complete_upload(w, uid, meta())
    att2 = NoteRevision.objects.get(id=rev.id).snapshot_json["attachments"][0]
    assert att2 == att
    import hashlib

    assert att["sha256"] == hashlib.sha256(b"first bytes").hexdigest()


# ---- 검토 ----

def test_approve_finalizes_exact_revision_with_attestation(world):
    from apps.notes.models import Note
    from apps.reviews.models import InternalAttestation

    v = complete_draft(world)
    rev = submit(world, v)
    review = open_review(rev.id)
    decide(world, review.id, rev.id)
    note = Note.objects.get(id=v.note_id)
    assert note.workflow_state == "FINALIZED" and note.latest_finalized_revision_id == rev.id
    att = InternalAttestation.objects.get(note_revision_id=rev.id, kind="REVIEW_APPROVE")
    assert att.actor_id == world.reviewer.id and att.statement_version == "review-v1"


def test_duplicate_approval_and_wrong_target_rejected(world):
    from apps.core.errors import DomainError

    v = complete_draft(world)
    rev = submit(world, v)
    review = open_review(rev.id)
    with pytest.raises(DomainError) as e:  # 열었던 버전과 다른 대상
        decide(world, review.id, review.id)
    assert e.value.status == 409
    decide(world, review.id, rev.id)
    with pytest.raises(DomainError) as e:
        decide(world, review.id, rev.id, version=1)
    assert e.value.status == 409


def test_self_review_is_blocked(world):
    from apps.core.errors import DomainError

    both_roles(world.writer)  # 방어선 시험: 운영에서는 만들어지지 않는 상태
    v = complete_draft(world)
    rev = submit(world, v)
    review = open_review(rev.id)
    with pytest.raises(DomainError):
        decide(world, review.id, rev.id, user=world.writer)


def test_return_requires_reason_and_keeps_submitted_text(world):
    from apps.core.errors import ValidationFailedError
    from apps.notes.models import Note, NoteRevision
    from apps.reviews.models import ReviewDecision

    v = complete_draft(world)
    rev = submit(world, v)
    review = open_review(rev.id)
    with pytest.raises(ValidationFailedError):
        decide(world, review.id, rev.id, decision="RETURN", reason=" ")
    decide(world, review.id, rev.id, decision="RETURN", reason="결과 근거 보완")
    assert Note.objects.get(id=v.note_id).workflow_state == "RETURNED"
    assert ReviewDecision.objects.get(review_request=review).reason == "결과 근거 보완"
    assert NoteRevision.objects.get(id=rev.id).snapshot_json["title"] == "업무 결과 기록"


def test_returned_note_is_resumed_and_resubmitted_as_next_revision(world):
    from apps.notes.models import Note

    v = complete_draft(world)
    rev1 = submit(world, v)
    decide(world, open_review(rev1.id).id, rev1.id, decision="RETURN", reason="보완")
    w = actor_for(world.writer)
    view = notes().resume_returned(w, v.note_id, meta())
    view = notes().save_draft(w, v.note_id, {"result_summary": "근거 보완함"}, view.etag, meta())
    rev2 = submit(world, view)
    assert rev2.version == 2
    note = Note.objects.get(id=v.note_id)
    assert note.latest_submitted_revision_id == rev2.id and note.id == v.note_id


def test_amendment_keeps_previous_final_until_new_approval(world):
    from apps.notes.models import Note, NoteRevision
    from apps.reviews.models import InternalAttestation

    v = complete_draft(world)
    rev1 = submit(world, v)
    decide(world, open_review(rev1.id).id, rev1.id)
    w = actor_for(world.writer)
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError):
        notes().start_amendment(w, v.note_id, rev1.id, meta(reason=" "))
    view = notes().start_amendment(w, v.note_id, rev1.id, meta(reason="단위 오기 정정"))
    note = Note.objects.get(id=v.note_id)
    assert note.workflow_state == "DRAFT" and note.latest_finalized_revision_id == rev1.id
    view = notes().save_draft(w, v.note_id, {"result_summary": "단위 정정: mPa·s", "work_date": "2026-10-20"}, view.etag, meta())
    rev2 = submit(world, view)
    assert NoteRevision.objects.get(id=rev2.id).amendment_reason == "단위 오기 정정"
    assert Note.objects.get(id=v.note_id).latest_finalized_revision_id == rev1.id  # 아직 승인 전
    decide(world, open_review(rev2.id).id, rev2.id)
    assert Note.objects.get(id=v.note_id).latest_finalized_revision_id == rev2.id
    # 이전 확정본과 서명은 그대로 남는다
    assert NoteRevision.objects.get(id=rev1.id).snapshot_json["work_date"] == "2026-10-18"
    assert InternalAttestation.objects.filter(note_revision_id=rev1.id).count() == 2


def test_signature_is_not_rewritten_by_later_changes(world):
    """AT-031: 표시명 변경·업무일 수정이 과거 서명·서버 시각을 바꾸지 않는다."""
    from apps.reviews.models import InternalAttestation

    v = complete_draft(world)
    rev = submit(world, v)
    att = InternalAttestation.objects.get(note_revision_id=rev.id)
    world.writer.display_name = "개명한 사용자"
    world.writer.save()
    att.refresh_from_db()
    assert att.actor_name_snapshot == "합성 사용자"
    field_names = {f.name for f in InternalAttestation._meta.get_fields()}
    assert not any(k in name for name in field_names for k in ("tsa", "timestamp_token", "certificate"))


def test_closed_project_still_allows_existing_review_but_archive_is_blocked(world):
    from apps.core.errors import StateConflictError
    from apps.projects.contracts import LifecycleInput
    from apps.projects.services import change_project_state, get_project

    v = complete_draft(world)
    as_legacy_note(v.note_id, world.project)  # 프로젝트 규칙은 옛 노트에만 걸린다
    rev = submit(world, v)
    a = actor_for(world.admin)
    r = change_project_state(a, world.project, LifecycleInput("CLOSED", get_project(a, world.project)["row_version"], "종료"), meta())
    with pytest.raises(StateConflictError):  # 미처리 제출본이 있으면 보관 차단
        change_project_state(a, world.project, LifecycleInput("ARCHIVED", r.version, "보관"), meta())
    decide(world, open_review(rev.id).id, rev.id)  # 종료 프로젝트에서도 기존 검토는 처리
    change_project_state(a, world.project, LifecycleInput("ARCHIVED", r.version, "보관"), meta())


def test_review_inbox_and_notifications(world, make_user):
    from apps.notifications import services as notif

    v = complete_draft(world)
    rev = submit(world, v)
    inbox = reviews().list_my_reviews(actor_for(world.reviewer))
    assert [(i["display_number"], i["revision_no"], i["title"]) for i in inbox] == [(notes_number(v), 1, "업무 결과 기록")]
    assert reviews().list_my_reviews(actor_for(world.writer)) == []
    n = notif.list_notifications(actor_for(world.reviewer))
    assert [x["kind"] for x in n] == ["REVIEW_REQUESTED"] and n[0]["title"] == "업무 결과 기록"

    # Approver 역할이 사라지면 검토함에서 빠진다(제출본은 모두 열람 가능하므로 알림 제목은 그대로)
    from apps.authorization.models import PermissionGrant

    PermissionGrant.objects.filter(user=world.reviewer).delete()
    assert reviews().list_my_reviews(actor_for(world.reviewer)) == []
    assert notif.list_notifications(actor_for(world.reviewer))[0]["accessible"] is True

    PermissionGrant.objects.create(user=world.reviewer, action="role.approver", scope_type="SYSTEM")
    decide(world, open_review(rev.id).id, rev.id, decision="RETURN", reason="보완")
    assert reviews().list_my_reviews(actor_for(world.reviewer)) == []  # 처리한 요청은 검토함에서 빠진다
    writer_notes = notif.list_notifications(actor_for(world.writer))
    assert [x["kind"] for x in writer_notes] == ["REVIEW_RETURNED"]
    notif.mark_read(actor_for(world.writer), writer_notes[0]["id"])
    assert notif.list_notifications(actor_for(world.writer))[0]["read"] is True


def test_submission_api_flow(api, world):
    from apps.reviews.models import ReviewRequest

    v = complete_draft(world)
    w = api()
    w.login("writer")
    auth = w.post("/api/v1/auth/reauthenticate", {"password": TEST_PASSWORD}).json()["data"]["auth_event_id"]
    reviewers = w.get(f"/api/v1/projects/{world.project}/reviewers").json()["data"]
    assert [r["login_name"] for r in reviewers] == ["reviewer"]
    res = w.post(f"/api/v1/notes/{v.note_id}/submissions", {
        "expected_draft_version": v.draft_version, "reviewer_id": str(world.reviewer.id),
        "auth_event_id": auth, "statement_version": "submit-v1"}, key="sub1")
    assert res.status_code == 201
    rev_id = res.json()["data"]["revision_id"]
    revs = w.get(f"/api/v1/notes/{v.note_id}/revisions").json()["data"]
    assert [r["revision_no"] for r in revs] == [1]

    r = api()
    r.login("reviewer")
    inbox = r.get("/api/v1/reviews").json()["data"]
    review = ReviewRequest.objects.get(note_revision_id=rev_id)
    detail = r.get(f"/api/v1/reviews/{review.id}").json()["data"]
    assert detail["revision"]["snapshot"]["title"] == "업무 결과 기록" and inbox[0]["id"] == str(review.id)
    auth2 = r.post("/api/v1/auth/reauthenticate", {"password": TEST_PASSWORD}).json()["data"]["auth_event_id"]
    res = r.post(f"/api/v1/reviews/{review.id}/decisions", {
        "expected_review_version": detail["row_version"], "target_revision_id": rev_id, "decision": "APPROVE",
        "auth_event_id": auth2}, key="d1")
    assert res.status_code == 200
    assert w.get(f"/api/v1/notes/{v.note_id}").json()["data"]["workflow_state"] == "FINALIZED"
