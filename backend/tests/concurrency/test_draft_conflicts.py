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
    from apps.notes.models import DraftCheckpoint

    return DraftCheckpoint.objects.filter(note_id=note_id).order_by("working_copy_version")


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
    assert checkpoints(v.note_id).count() == 1


@pytest.mark.django_db
def test_every_real_change_is_a_full_checkpoint_and_noop_is_skipped(make_user):
    admin = make_user("admin", admin=True)
    v = make_note(admin)
    a = actor_for(admin)
    v1 = notes().save_draft(a, v.note_id, {"title": "첫 저장", "result_summary": "결과 대기"}, v.etag, meta())
    v2 = notes().save_draft(a, v.note_id, {"title": "첫 저장"}, v1.etag, meta())  # 바뀐 것 없음
    assert v2.draft_version == 1
    v3 = notes().save_draft(a, v.note_id, {"title": "둘째 저장"}, v2.etag, meta())
    cps = list(checkpoints(v.note_id))
    assert [c.working_copy_version for c in cps] == [1, 2]
    assert cps[0].snapshot_json["title"] == "첫 저장" and cps[0].snapshot_json["result_summary"] == "결과 대기"
    assert cps[1].snapshot_json["result_summary"] == "결과 대기"  # 전체 스냅샷
    assert v3.draft_version == 2


@pytest.mark.django_db
def test_restore_checkpoint_is_a_new_version(make_user):
    from apps.core.errors import DomainError

    admin = make_user("admin", admin=True)
    v = make_note(admin)
    a = actor_for(admin)
    v1 = notes().save_draft(a, v.note_id, {"title": "좋은 문장"}, v.etag, meta())
    v2 = notes().save_draft(a, v.note_id, {"title": "실수로 지움"}, v1.etag, meta())
    first = checkpoints(v.note_id).first()
    listed = notes().list_checkpoints(a, v.note_id)
    assert [c["version"] for c in listed] == [2, 1]

    with pytest.raises(DomainError) as e:
        notes().restore_checkpoint(a, v.note_id, first.id, v1.draft_version, meta())
    assert (e.value.status, e.value.code) == (409, "DRAFT_VERSION_CONFLICT")
    restored = notes().restore_checkpoint(a, v.note_id, first.id, v2.draft_version, meta())
    assert restored.draft_version == 3 and restored.content["title"] == "좋은 문장"
    assert checkpoints(v.note_id).count() == 3  # 복원도 이력으로 남는다


@pytest.mark.django_db
def test_checkpoints_follow_draft_visibility(make_user):
    from apps.core.errors import NotFoundError

    admin = make_user("admin", admin=True)
    v = make_note(admin)
    with pytest.raises(NotFoundError):
        notes().list_checkpoints(actor_for(make_user()), v.note_id)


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
    assert checkpoints(v.note_id).count() == 1


@pg_only
@pytest.mark.django_db(transaction=True)
def test_parallel_retries_with_same_key_apply_once(make_user):
    admin = make_user("admin", admin=True)
    v = make_note(admin)
    a = actor_for(admin)
    results = _parallel(4, lambda i: notes().save_draft(a, v.note_id, {"title": "같은 요청"}, v.etag, meta("retry-key")))
    assert all(r[0] == "ok" for r in results), results
    assert sorted(r[1].replayed for r in results) == [False, True, True, True]
    assert checkpoints(v.note_id).count() == 1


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


@pytest.mark.django_db
def test_checkpoint_api(api, make_user):
    admin = make_user("admin", admin=True)
    v = make_note(admin)
    a = api()
    a.login("admin")
    path = f"/api/v1/notes/{v.note_id}"
    r1 = a.patch(f"{path}/draft", {"title": "원래"}, key="s1", headers={"HTTP_IF_MATCH": v.etag})
    a.patch(f"{path}/draft", {"title": "바뀜"}, key="s2", headers={"HTTP_IF_MATCH": r1["ETag"]})
    cps = a.get(f"{path}/checkpoints").json()["data"]
    assert [c["title"] for c in cps] == ["바뀜", "원래"]
    res = a.post(f"{path}/restore-checkpoint", {"checkpoint_id": cps[1]["id"], "expected_version": 2}, key="r1")
    assert res.status_code == 200 and res.json()["data"]["draft"]["title"] == "원래"
    assert res["ETag"] == f'"draft-{v.note_id}-3"'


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
