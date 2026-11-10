"""T18 — FR-023, FR-005 / AT-066, AT-067: 새 실험 복제와 같은 실험 후속 기록."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_submission import complete_draft, decide, grant, open_review, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db

ITEMS = ["title", "purpose", "body", "formulation_description"]


@pytest.fixture
def source(world):
    """실험이 연결된 확정 노트."""
    from apps.catalog.services import register_experiment

    w = actor_for(world.writer)
    exp = register_experiment(w, {"project_id": str(world.project), "code": "E-1", "title": "점도"}, meta())
    v = complete_draft(world, purpose="점도 비교", formulation_description="기준 배합", interpretation="해석",
                       primary_experiment_state="LINKED", primary_experiment_id=str(exp), experiment_none_reason=None,
                       body_json={"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": "방법"}]}]})
    rev = submit(world, v)
    decide(world, open_review(rev.id).id, rev.id)
    return type("S", (), {"world": world, "note_id": v.note_id, "experiment": exp, "revision": rev})


def copy(s, mode, items=ITEMS, user=None, key=None, **extra):
    from apps.notes.copies import copy_note

    return copy_note(actor_for(user or s.world.writer), s.note_id, {"mode": mode, "items": items, **extra}, meta(key))


def test_new_experiment_copy_gets_new_id_and_no_results_or_review_state(source):
    from apps.notes.models import Note, NoteRevision

    v = copy(source, "NEW_EXPERIMENT", work_date="2026-10-05")
    d = v.content
    assert v.note_id != source.note_id and d["display_number"] != Note.objects.get(id=source.note_id).display_number
    assert d["title"] == "업무 결과 기록" and d["purpose"] == "점도 비교" and d["formulation_description"] == "기준 배합"
    assert d["body_json"]["content"][0]["content"][0]["text"] == "방법"
    assert d["result_summary"] == "" and d["result_status"] == "" and d["interpretation"] == ""
    assert d["primary_experiment_state"] == "UNSET" and d["work_date"] == "2026-10-05"
    assert d["workflow_state"] == "DRAFT" and d["latest_finalized_revision_no"] is None
    assert not NoteRevision.objects.filter(note_id=v.note_id).exists()
    note = Note.objects.get(id=v.note_id)
    assert note.copied_from_id == source.note_id and note.copy_mode == "NEW_EXPERIMENT"


def test_follow_up_keeps_the_same_experiment(source):
    v = copy(source, "FOLLOW_UP")
    assert v.content["primary_experiment_state"] == "LINKED"
    assert v.content["primary_experiment"]["id"] == str(source.experiment)


def test_unselected_items_are_not_copied(source):
    v = copy(source, "NEW_EXPERIMENT", items=["title"])
    assert v.content["title"] == "업무 결과 기록" and v.content["purpose"] == "" and v.content["body_json"]["content"] == []


def test_follow_up_requires_a_linked_experiment(world):
    from apps.core.errors import ValidationFailedError
    from apps.notes.copies import copy_note

    v = complete_draft(world)  # 실험 없음(NONE)
    with pytest.raises(ValidationFailedError):
        copy_note(actor_for(world.writer), v.note_id, {"mode": "FOLLOW_UP", "items": ["title"]}, meta())


def test_copies_the_submitted_version_not_later_draft_edits(source):
    from apps.notes.services import get_draft_view, save_draft, start_amendment

    w = actor_for(source.world.writer)
    d = start_amendment(w, source.note_id, source.revision.id, meta(reason="정정"))
    save_draft(w, source.note_id, {"purpose": "정정 중 바꾼 목적"}, d.etag, meta())
    assert copy(source, "NEW_EXPERIMENT").content["purpose"] == "점도 비교"
    assert get_draft_view(w, source.note_id).content["purpose"] == "정정 중 바꾼 목적"


def test_unknown_mode_or_item_rejected(source):
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError):
        copy(source, "CLONE")
    with pytest.raises(ValidationFailedError):
        copy(source, "NEW_EXPERIMENT", items=["result_summary"])


def test_reviewer_and_outsider_cannot_copy(source, make_user):
    from apps.core.errors import NotFoundError, PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        copy(source, "NEW_EXPERIMENT", user=source.world.reviewer)  # 열람은 되지만 작성 권한이 없다
    outsider = make_user("outsider", approver=True)
    with pytest.raises((PermissionDeniedError, NotFoundError)):
        copy(source, "NEW_EXPERIMENT", user=outsider)


def test_same_request_key_creates_one_copy(source):
    from apps.notes.models import Note

    a = copy(source, "NEW_EXPERIMENT", key="copy-1")
    b = copy(source, "NEW_EXPERIMENT", key="copy-1")
    assert a.note_id == b.note_id and Note.objects.filter(copied_from_id=source.note_id).count() == 1
