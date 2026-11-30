"""T53-c 멘션이 곧 출처 연결 (FR-035·FR-008, A-219). AT-251."""
import pytest

from apps.core.errors import ValidationFailedError
from tests.conftest import actor_for, meta, new_experiment


def body_with(*mentions):
    return {"type": "doc", "content": [{"type": "paragraph", "content": [
        {"type": "mention", "attrs": {"kind": k, "id": str(i), "label": "멘션", "version_id": None}} for k, i in mentions]}]}


@pytest.fixture
def world(make_user):
    from apps.notes import services as notes
    from apps.projects import services as projects

    from apps.notes.contracts import DraftCreateInput

    u = make_user(initials="MPV")
    a = actor_for(u)
    pid = projects.create_project(a, projects.ProjectInput("MP1", "출처 시험"), meta())
    view = notes.create_note(a, DraftCreateInput(), meta())
    return u, pid, view.note_id


def save(user, note_id, **changes):
    from apps.notes import services as notes

    view = notes.get_draft_view(actor_for(user), note_id)
    return notes.save_draft(actor_for(user), note_id, changes, view.etag, meta())


def included(note_id):
    from apps.notes.models import NoteExperiment

    return {str(x) for x in NoteExperiment.objects.filter(note_id=note_id).values_list("experiment_id", flat=True)}


def test_mentioned_experiments_become_included_and_leave_when_unmentioned(world):  # AT-251
    u, pid, nid = world
    e1, e2 = new_experiment(u, pid, title="첫"), new_experiment(u, pid, title="둘")
    save(u, nid, no_experiments=True)
    save(u, nid, body_json=body_with(("experiment", e1), ("experiment", e2), ("ticket", "MP1-1")))
    assert included(nid) == {str(e1), str(e2)}
    from apps.notes.models import NoteWorkingCopy

    assert NoteWorkingCopy.objects.get(note_id=nid).no_experiments is False  # 멘션이 생기면 '실험 없음'이 풀린다
    save(u, nid, body_json=body_with(("experiment", e2)))
    assert included(nid) == {str(e2)}


def test_unsubmitted_experiment_mentions_are_rejected(world):
    u, pid, nid = world
    draft = new_experiment(u, pid, submit=False)
    with pytest.raises(ValidationFailedError):
        save(u, nid, body_json=body_with(("experiment", draft)))
    assert included(nid) == set()
