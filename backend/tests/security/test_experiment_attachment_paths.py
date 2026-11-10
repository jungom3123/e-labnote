"""O-36: 제출 전 실험 첨부 원본은 내보내기·노트 복사로도 새지 않는다."""
import json

import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_experiments import attach_file, ex, make
from tests.integration.test_submission import complete_draft, decide, open_review, submit
from tests.security.test_exports import create, package, work, world  # noqa: F401

pytestmark = pytest.mark.django_db


@pytest.fixture
def note_with_hidden(world):
    """writer가 자기 초안 실험의 첨부를 자기 노트에 붙여 확정한 노트(실험은 아직 초안)."""
    from apps.notes import services as submission

    eid = make(world.writer, world)
    vid = attach_file(world.writer, eid, "초안첨부.txt", b"draft attachment bytes")
    ex().add_attachment(actor_for(world.writer), eid, {"asset_version_id": vid}, meta())
    v = complete_draft(world)
    submission.add_attachment(actor_for(world.writer), v.note_id, {"asset_version_id": vid}, meta())
    rev = submit(world, v)
    decide(world, open_review(rev.id).id, rev.id)
    return type("H", (), {"eid": eid, "vid": vid, "note_id": v.note_id})


def test_export_by_non_author_leaves_out_hidden_attachment(world, note_with_hidden):
    h = note_with_hidden
    job = create(world.reader, note_id=h.note_id, include_attachments=True)
    work()
    z = package(world.reader, job.job_id)
    assert not any(n.startswith("attachments/") for n in z.namelist()) and json.loads(z.read("manifest.json"))["attachments"] == []
    # 올린 사람은 자기 원본을 받는다. 제출 뒤에는 누구나.
    job = create(world.writer, note_id=h.note_id, include_attachments=True)
    work()
    assert any(n.startswith("attachments/") for n in package(world.writer, job.job_id).namelist())
    ex().submit_experiment(actor_for(world.writer), h.eid, 0, meta())
    job = create(world.reader, note_id=h.note_id, include_attachments=True)
    work()
    assert any(n.startswith("attachments/") for n in package(world.reader, job.job_id).namelist())


def test_copy_with_hidden_attachment_is_404_for_non_author(world, note_with_hidden):
    from apps.core.errors import NotFoundError
    from apps.notes.copies import copy_note
    from tests.integration.test_submission import grant

    h = note_with_hidden
    grant(world.reader, world.project, "notes.create", "notes.edit", "notes.draft.read")
    data = {"mode": "NEW_EXPERIMENT", "items": ["title", "attachments"]}
    with pytest.raises(NotFoundError):
        copy_note(actor_for(world.reader), h.note_id, data, meta())
    copy_note(actor_for(world.writer), h.note_id, data, meta())  # 올린 사람은 된다
    ex().submit_experiment(actor_for(world.writer), h.eid, 0, meta())
    copy_note(actor_for(world.reader), h.note_id, data, meta())  # 제출 뒤에는 누구나
