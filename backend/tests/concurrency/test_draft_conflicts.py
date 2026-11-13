"""T08 — FR-008, NFR-004 / AT-018, AT-019."""
import threading

import pytest
from django.db import connection

from tests.conftest import actor_for, grant_author, meta

pg_only = pytest.mark.skipif("connection.vendor != 'postgresql'", reason="실제 병렬 트랜잭션은 PostgreSQL에서만 의미 있다(ELN_TEST_PG=1)")


def notes():
    from apps.notes import services

    return services


def make_note(admin):
    from apps.notes.contracts import DraftCreateInput
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    p = create_project(actor_for(admin), ProjectInput("P-1", "합성"), meta())
    grant_author(admin, p)
    return notes().create_note(actor_for(admin), DraftCreateInput(), meta())


def checkpoints(note_id):
    """AT-139: 초안 저장은 체크포인트를 만들지 않는다 — 옛 테이블은 비어 있어야 한다."""
    from apps.notes.models import DraftCheckpoint

    return DraftCheckpoint.objects.filter(note_id=note_id)


def saved_events(note_id):
    from apps.audit.models import AuditEvent

    return AuditEvent.objects.filter(action="note.draft_saved", resource_id=str(note_id))


@pytest.mark.django_db
def test_two_saves_from_same_version_one_wins(make_user):
    from apps.core.errors import DomainError

    admin = make_user("admin", admin=True)
    v = make_note(admin)
    a = actor_for(admin)
    notes().save_draft(a, v.note_id, {"title": "탭 1"}, v.etag, meta())
    with pytest.raises(DomainError) as e:
        notes().save_draft(a, v.note_id, {"title": "탭 2"}, v.etag, meta())
    assert e.value.status == 412 and e.value.fields["current_version"] == "1"
    assert notes().get_draft(a, v.note_id)["title"] == "탭 1"


@pytest.mark.django_db
def test_lost_response_retry_creates_no_duplicates(make_user):
    admin = make_user("admin", admin=True)
    v = make_note(admin)
    a = actor_for(admin)
    first = notes().save_draft(a, v.note_id, {"title": "한 번"}, v.etag, meta("same-key"))
    again = notes().save_draft(a, v.note_id, {"title": "한 번"}, v.etag, meta("same-key"))
    assert (first.replayed, again.replayed) == (False, True)
    assert first.draft_version == again.draft_version == 1
    assert checkpoints(v.note_id).count() == 0 and saved_events(v.note_id).count() == 1


@pytest.mark.django_db
def test_real_change_bumps_version_without_checkpoint_and_noop_is_skipped(make_user):
    admin = make_user("admin", admin=True)
    v = make_note(admin)
    a = actor_for(admin)
    v1 = notes().save_draft(a, v.note_id, {"title": "첫 저장", "result_summary": "결과 대기"}, v.etag, meta())
    v2 = notes().save_draft(a, v.note_id, {"title": "첫 저장"}, v1.etag, meta())  # 바뀐 것 없음
    assert v2.draft_version == 1
    v3 = notes().save_draft(a, v.note_id, {"title": "둘째 저장"}, v2.etag, meta())
    assert v3.draft_version == 2 and saved_events(v.note_id).count() == 2
    assert checkpoints(v.note_id).count() == 0


def test_checkpoint_endpoints_are_gone_and_old_rows_are_kept(api, make_user):
    """AT-139: 체크포인트 목록·복원 끝점은 404. 이미 쌓인 행은 그대로다."""
    from apps.notes.models import DraftCheckpoint

    admin = make_user("admin", admin=True)
    v = make_note(admin)
    DraftCheckpoint.objects.create(note_id=v.note_id, working_copy_version=0, snapshot_json={}, snapshot_hash="x", actor_id=admin.id)
    a = api()
    a.login("admin")
    path = f"/api/v1/notes/{v.note_id}"
    assert a.get(f"{path}/checkpoints").status_code == 404
    assert a.post(f"{path}/restore-checkpoint", {"checkpoint_id": str(v.note_id), "expected_version": 0}, key="r1").status_code == 404
    assert not hasattr(notes(), "list_checkpoints") and not hasattr(notes(), "restore_checkpoint")
    assert checkpoints(v.note_id).count() == 1


def _parallel(n, fn):
    barrier = threading.Barrier(n)
    results = []

    def run(i):
        barrier.wait()
        try:
            results.append(("ok", fn(i)))
        except Exception as e:  # noqa: BLE001
            results.append(("err", e))
        finally:
            connection.close()

    threads = [threading.Thread(target=run, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return results


@pg_only
@pytest.mark.django_db(transaction=True)
def test_parallel_saves_only_one_succeeds(make_user):
    admin = make_user("admin", admin=True)
    v = make_note(admin)
    a = actor_for(admin)
    results = _parallel(8, lambda i: notes().save_draft(a, v.note_id, {"title": f"동시 {i}"}, v.etag, meta()))
    oks = [r for r in results if r[0] == "ok"]
    errs = [r[1] for r in results if r[0] == "err"]
    assert len(oks) == 1
    assert all(getattr(e, "status", None) == 412 for e in errs), errs
    assert checkpoints(v.note_id).count() == 0 and saved_events(v.note_id).count() == 1


@pg_only
@pytest.mark.django_db(transaction=True)
def test_parallel_retries_with_same_key_apply_once(make_user):
    admin = make_user("admin", admin=True)
    v = make_note(admin)
    a = actor_for(admin)
    results = _parallel(4, lambda i: notes().save_draft(a, v.note_id, {"title": "같은 요청"}, v.etag, meta("retry-key")))
    assert all(r[0] == "ok" for r in results), results
    assert sorted(r[1].replayed for r in results) == [False, True, True, True]
    assert checkpoints(v.note_id).count() == 0 and saved_events(v.note_id).count() == 1


@pg_only
@pytest.mark.django_db(transaction=True)
def test_parallel_note_creation_numbers_never_collide(make_user):
    from apps.notes.contracts import DraftCreateInput
    from apps.notes.models import Note
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    admin = make_user("admin", admin=True)
    a = actor_for(admin)
    p = create_project(a, ProjectInput("P-9", "번호"), meta())
    grant_author(admin, p)
    results = _parallel(8, lambda i: notes().create_note(a, DraftCreateInput(), meta()))
    assert all(r[0] == "ok" for r in results), results
    numbers = Note.objects.filter(author_user=admin).values_list("display_number", flat=True)
    assert sorted(int(n.rsplit("-", 1)[1]) for n in numbers) == list(range(1, 9)) and len(set(numbers)) == 8  # 같은 이니셜·같은 날 동시 발급(T32)


@pg_only
@pytest.mark.django_db(transaction=True)
def test_parallel_experiment_numbers_do_not_collide(make_user):
    """AT-104: 같은 프로젝트·같은 실험일에 동시에 만들어도 번호가 겹치지 않는다."""
    from apps.catalog import experiments
    from apps.catalog.models import Experiment

    admin = make_user("admin", admin=True)
    from apps.projects.models import Project

    make_note(admin)
    p = Project.objects.get(code="P-1").id
    a = actor_for(admin)
    results = _parallel(6, lambda i: experiments.register_experiment(a, {"project_id": str(p), "work_date": "2026-04-01"}, meta()))
    assert all(r[0] == "ok" for r in results), results
    codes = sorted(Experiment.objects.filter(project_id=p).values_list("code", flat=True))
    assert codes == ["P-1-T260401", "P-1-T260401-2", "P-1-T260401-3", "P-1-T260401-4", "P-1-T260401-5", "P-1-T260401-6"]
