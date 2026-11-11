"""T24 — FR-025 / AT-075, AT-076 (A-21, D-20): 이미지·텍스트 복사는 한 번에 노트 하나, 서버 권한·감사."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_submission import complete_draft, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db


def clip(user, note_ids, fmt="TEXT", mode=None, **extra):
    from apps.core.contracts import ActorContext, SessionMode
    from apps.notes.clipboard import clipboard_content

    a = actor_for(user)
    if mode:
        a = ActorContext(a.user_id, a.session_id, SessionMode.REVIEW_ONLY, a.authz_epoch)
    return clipboard_content(a, {"note_ids": [str(n) for n in note_ids], "format": fmt, **extra}, meta())


def test_text_copy_of_latest_visible_revision_is_audited(world):
    from apps.audit.models import AuditEvent

    v = complete_draft(world, body_json={"type": "doc", "content": [
        {"type": "paragraph", "content": [{"type": "text", "text": "H"}, {"type": "text", "text": "2", "marks": [{"type": "subscript"}]}]}]})
    rev = submit(world, v)
    out = clip(world.reviewer, [v.note_id])
    assert out["format"] == "TEXT" and out["revision_no"] == 1
    from apps.notes.models import Note

    assert out["lines"][0].startswith(f"{Note.objects.get(id=v.note_id).display_number} v1 · 업무 결과 기록")
    assert "H₂" in out["text"] and "결과: 자료 정리 결과를 기록함" in out["text"]
    assert out["link"] == f"#/notes/{v.note_id}/revisions/{rev.id}"
    assert AuditEvent.objects.filter(action="note.copied_out", actor_id=world.reviewer.id).count() == 1


def test_more_than_one_note_is_rejected(world):
    from apps.core.errors import ValidationFailedError

    a, b = complete_draft(world), complete_draft(world)
    submit(world, a)
    submit(world, b)
    for fmt in ("TEXT", "IMAGE"):
        with pytest.raises(ValidationFailedError):
            clip(world.writer, [a.note_id, b.note_id], fmt)


def test_unknown_format_rejected(world):
    from apps.core.errors import ValidationFailedError

    v = complete_draft(world)
    with pytest.raises(ValidationFailedError):
        clip(world.writer, [v.note_id], "PDF")


def test_review_only_session_cannot_copy_text_or_image(world):
    from apps.authorization.mode_policy import ModeRestrictedError

    v = complete_draft(world)
    submit(world, v)
    with pytest.raises(ModeRestrictedError):
        clip(world.reviewer, [v.note_id], mode="REVIEW_ONLY")


def test_attachment_bytes_are_not_included_only_names(world):
    v = complete_draft(world)
    submit(world, v)
    out = clip(world.writer, [v.note_id])
    assert "sha256" not in out["text"] and "storage" not in out["text"]  # 원본 바이트·저장 위치 없음


def test_drafts_only_copyable_by_their_author(world, make_user):
    from apps.core.errors import NotFoundError

    v = complete_draft(world)  # 제출 전
    assert clip(world.writer, [v.note_id])["revision_no"] is None
    with pytest.raises(NotFoundError):
        clip(world.reviewer, [v.note_id])


def test_specific_revision_and_permission(world, make_user):
    from apps.core.errors import NotFoundError, ValidationFailedError

    v = complete_draft(world)
    rev = submit(world, v)
    assert clip(world.reviewer, [v.note_id], revision_id=str(rev.id))["revision_no"] == 1
    other = complete_draft(world)
    with pytest.raises((NotFoundError, ValidationFailedError)):
        clip(world.reviewer, [other.note_id], revision_id=str(rev.id))  # 다른 노트의 개정본
    assert clip(make_user("outsider"), [v.note_id])["revision_no"] == 1  # 제출본은 로그인 사용자 모두 열람
