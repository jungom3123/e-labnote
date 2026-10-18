"""T09 — 검토 경쟁 (AT-029). 병렬 시험은 ELN_TEST_PG=1에서만 실행한다."""
import pytest
from django.db import connection

from tests.concurrency.test_draft_conflicts import _parallel, pg_only
from tests.conftest import actor_for, meta
from tests.integration.test_submission import complete_draft, decide, grant, open_review, reauth, submit


@pytest.fixture
def world(make_user, settings, tmp_path):
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    admin = make_user("admin", admin=True)
    project = create_project(actor_for(admin), ProjectInput("P-1", "합성"), meta())
    writer, reviewer = make_user("writer"), make_user("reviewer")
    grant(writer, project, "notes.read", "notes.create", "notes.edit", "notes.submit", "notes.draft.read", "notes.amend")
    grant(reviewer, project, "notes.read", "notes.review")
    return type("W", (), {"admin": admin, "project": project, "writer": writer, "reviewer": reviewer})


@pytest.mark.django_db
def test_reviewer_cannot_approve_after_target_changed(world):
    """검토자가 v1을 연 뒤 반려·재제출(v2)이 진행됐다면 v1 승인은 거부하고 v2를 자동 승인하지 않는다."""
    from apps.core.errors import DomainError
    from apps.notes import services as notes
    from apps.notes.models import Note

    v = complete_draft(world)
    rev1 = submit(world, v)
    review1 = open_review(rev1.id)
    seen_version = review1.row_version  # 검토자가 화면을 연 시점
    decide(world, review1.id, rev1.id, decision="RETURN", reason="보완")
    view = notes.resume_returned(actor_for(world.writer), v.note_id, meta())
    view = notes.save_draft(actor_for(world.writer), v.note_id, {"result_summary": "보완함"}, view.etag, meta())
    rev2 = submit(world, view)
    with pytest.raises(DomainError) as e:
        decide(world, review1.id, rev1.id, version=seen_version)
    assert e.value.status == 409
    assert Note.objects.get(id=v.note_id).workflow_state == "SUBMITTED"
    assert open_review(rev2.id).status == "OPEN"


@pg_only
@pytest.mark.django_db(transaction=True)
def test_parallel_double_approval_applies_once(world):
    from apps.reviews.models import InternalAttestation, ReviewDecision

    v = complete_draft(world)
    rev = submit(world, v)
    review = open_review(rev.id)
    auths = [reauth(world.reviewer) for _ in range(4)]
    results = _parallel(4, lambda i: decide(world, review.id, rev.id, auth=auths[i]))
    assert sum(r[0] == "ok" for r in results) == 1, results
    assert all(getattr(r[1], "status", None) == 409 for r in results if r[0] == "err")
    assert ReviewDecision.objects.filter(review_request=review).count() == 1
    assert InternalAttestation.objects.filter(note_revision_id=rev.id, kind="REVIEW_APPROVE").count() == 1


@pg_only
@pytest.mark.django_db(transaction=True)
def test_parallel_submissions_create_one_revision(world):
    from apps.notes.models import NoteRevision

    v = complete_draft(world)
    auths = [reauth(world.writer) for _ in range(4)]
    results = _parallel(4, lambda i: submit(world, v, auth=auths[i]))
    assert sum(r[0] == "ok" for r in results) == 1, results
    assert NoteRevision.objects.filter(note_id=v.note_id).count() == 1
    assert connection.vendor == "postgresql"
