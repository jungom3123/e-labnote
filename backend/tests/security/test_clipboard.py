"""T24·T36 — FR-025 / AT-075, AT-140 (A-21, D-20): 이미지·텍스트 복사는 노트 1~20개, 서버 권한·노트별 감사."""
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
    out = clip(world.reviewer, [v.note_id])["items"][0]
    assert out["revision_no"] == 1
    from apps.notes.models import Note

    assert out["lines"][0].startswith(f"{Note.objects.get(id=v.note_id).display_number} v1 · 업무 결과 기록")
    assert "H₂" in out["text"] and "결과: 자료 정리 결과를 기록함" in out["text"]
    assert out["link"] == f"#/notes/{v.note_id}/revisions/{rev.id}"
    assert AuditEvent.objects.filter(action="note.copied_out", actor_id=world.reviewer.id).count() == 1


def test_several_notes_copy_at_once_with_one_audit_each_and_skip_unreadable(world):
    """AT-140: 1~20개를 한 번에 복사한다. 볼 수 없는 노트는 skipped, 노트마다 감사기록 한 건."""
    from apps.audit.models import AuditEvent

    a, b = complete_draft(world), complete_draft(world)
    submit(world, a)
    submit(world, b)
    draft_only = complete_draft(world)  # 제출 전 초안은 검토자가 볼 수 없다
    for fmt in ("TEXT", "IMAGE"):
        out = clip(world.reviewer, [b.note_id, a.note_id, draft_only.note_id], fmt)
        assert out["format"] == fmt and [i["note_id"] for i in out["items"]] == [str(b.note_id), str(a.note_id)]
        assert out["skipped"] == [str(draft_only.note_id)] and all(i["link"].startswith("#/notes/") for i in out["items"])
    assert AuditEvent.objects.filter(action="note.copied_out", actor_id=world.reviewer.id).count() == 4


def test_note_ids_limits_duplicates_and_revision_id(world):
    import uuid

    from apps.core.errors import NotFoundError, ValidationFailedError

    a = complete_draft(world)
    rev = submit(world, a)
    for bad in ([], [a.note_id, a.note_id], [uuid.uuid4() for _ in range(21)]):
        with pytest.raises(ValidationFailedError) as e:
            clip(world.writer, bad)
        assert "note_ids" in e.value.fields
    b = complete_draft(world)
    submit(world, b)
    with pytest.raises(ValidationFailedError) as e:
        clip(world.writer, [a.note_id, b.note_id], revision_id=str(rev.id))
    assert "revision_id" in e.value.fields
    assert len(clip(world.writer, [a.note_id])["items"]) == 1
    with pytest.raises(NotFoundError):  # 볼 수 있는 노트가 하나도 없음
        clip(world.writer, [uuid.uuid4(), uuid.uuid4()])
    assert len(clip(world.writer, [a.note_id, uuid.uuid4()])["items"]) == 1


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
    out = clip(world.writer, [v.note_id])["items"][0]
    assert "sha256" not in out["text"] and "storage" not in out["text"]  # 원본 바이트·저장 위치 없음


def test_drafts_only_copyable_by_their_author(world, make_user):
    from apps.core.errors import NotFoundError

    v = complete_draft(world)  # 제출 전
    assert clip(world.writer, [v.note_id])["items"][0]["revision_no"] is None
    with pytest.raises(NotFoundError):
        clip(world.reviewer, [v.note_id])


def test_specific_revision_and_permission(world, make_user):
    from apps.core.errors import NotFoundError, ValidationFailedError

    v = complete_draft(world)
    rev = submit(world, v)
    assert clip(world.reviewer, [v.note_id], revision_id=str(rev.id))["items"][0]["revision_no"] == 1
    other = complete_draft(world)  # 검토자가 볼 수 없는 남의 초안
    with pytest.raises(NotFoundError):  # 다른 노트의 개정본: 볼 수 없는 노트와 같은 404(존재 여부 비노출)
        clip(world.reviewer, [other.note_id], revision_id=str(rev.id))
    with pytest.raises(NotFoundError):
        clip(world.reviewer, ["00000000-0000-4000-8000-000000000000"], revision_id=str(rev.id))
    with pytest.raises(ValidationFailedError) as e:  # 형식이 틀린 개정본 ID는 500이 아니라 422
        clip(world.reviewer, [v.note_id], revision_id="abc")
    assert "revision_id" in e.value.fields
    assert clip(make_user("outsider"), [v.note_id])["items"][0]["revision_no"] == 1  # 제출본은 로그인 사용자 모두 열람


def test_malformed_or_case_variant_ids_fail_before_any_audit(world):
    from apps.audit.models import AuditEvent
    from apps.core.errors import ValidationFailedError

    v = complete_draft(world)
    submit(world, v)
    with pytest.raises(ValidationFailedError) as e:
        clip(world.writer, [v.note_id, "not-a-uuid"])
    assert "note_ids" in e.value.fields and not AuditEvent.objects.filter(action="note.copied_out").exists()
    with pytest.raises(ValidationFailedError):  # 대소문자만 다른 같은 ID
        clip(world.writer, [str(v.note_id), str(v.note_id).upper()])
    assert not AuditEvent.objects.filter(action="note.copied_out").exists()
