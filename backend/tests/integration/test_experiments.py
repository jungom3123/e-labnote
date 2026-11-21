"""T30 — FR-030 / AT-104, AT-106, AT-108: 실험 번호·필드·칸·불러오기·폐기·첨부."""
import io

import pytest

from tests import files
from tests.conftest import actor_for, meta
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


def ex():
    from apps.catalog import experiments

    return experiments


def make(user, world, **data):
    return ex().register_experiment(actor_for(user), {"project_id": str(world.project), **data}, meta())


def view(user, eid):
    return ex().get_experiment(actor_for(user), eid)


def audit(eid, action):
    from apps.audit.models import AuditEvent

    return list(AuditEvent.objects.filter(resource_id=eid, action=action).order_by("at"))


@pytest.fixture(autouse=True)
def _assets(settings, tmp_path):
    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None


# ---- AT-104 번호 ----

def test_codes_are_issued_per_day_and_project(world):
    from apps.catalog.models import Experiment
    from apps.notes.services import today_seoul
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    w = world.writer
    codes = [view(w, make(w, world, work_date=d))["code"] for d in ("2026-04-01", "2026-04-01", "2026-04-01", "2026-04-02")]
    assert codes == ["P1-T260401", "P1-T260401-2", "P1-T260401-3", "P1-T260402"]  # A-78
    other = create_project(actor_for(world.admin), ProjectInput("P2", "다른"), meta())

    def make_other(day):
        return view(w, ex().register_experiment(actor_for(w), {"project_id": str(other), "work_date": day}, meta()))["code"]

    assert make_other("2026-04-01") == "P2-T260401"  # 프로젝트마다 따로
    Experiment.objects.create(project_id=other, code="T260501", status="SUBMITTED", created_by_id=w.id)  # 옛 행이 같은 꼴
    assert make_other("2026-05-01") == "P2-T260501-2"  # 약어 없는 옛 번호도 센다
    assert view(w, make(w, world))["work_date"] == today_seoul().isoformat()


def test_code_input_is_rejected_and_same_key_creates_once(world):
    from apps.core.errors import IdempotencyMismatchError, ValidationFailedError

    w = actor_for(world.writer)
    with pytest.raises(ValidationFailedError) as err:
        ex().register_experiment(w, {"project_id": str(world.project), "code": "E-1"}, meta())
    assert "code" in err.value.fields
    m = meta("same-key")
    first = ex().register_experiment(w, {"project_id": str(world.project), "work_date": "2026-04-01"}, m)
    assert ex().register_experiment(w, {"project_id": str(world.project), "work_date": "2026-04-01"}, m) == first
    with pytest.raises(IdempotencyMismatchError):
        ex().register_experiment(w, {"project_id": str(world.project), "work_date": "2026-04-02"}, m)
    with pytest.raises(ValidationFailedError):
        ex().register_experiment(w, {"project_id": str(world.project), "work_date": "04/01"}, meta())


def test_fixed_fields_cannot_be_patched_and_closed_project_blocks_create(world):
    from apps.core.errors import StateConflictError, ValidationFailedError
    from apps.projects.models import Project

    eid = make(world.writer, world)
    for key in ("work_date", "code", "project_id", "status", "slots"):
        with pytest.raises(ValidationFailedError) as err:
            ex().update_experiment(actor_for(world.writer), eid, {key: "x"}, 0, meta())
        assert key in err.value.fields
    Project.objects.filter(id=world.project).update(status="ARCHIVED")
    with pytest.raises(StateConflictError):
        make(world.writer, world)


# ---- AT-106 필드·칸·불러오기 ----

def test_fields_can_be_empty_and_updates_are_audited_without_text(world):
    from apps.core.errors import StateConflictError, ValidationFailedError

    w, a = world.writer, actor_for(world.writer)
    eid = make(w, world)
    e = view(w, eid)
    assert e["status"] == "DRAFT" and e["title"] == e["purpose"] == "" and e["slots"] == [{"id": "s1", "name": "", "table_id": None}]
    assert ex().update_experiment(a, eid, {"purpose": "비밀 본문 123"}, 0, meta()).version == 1
    ev = audit(eid, "experiment.updated")[-1]
    assert ev.before_ref.startswith("purpose#") and ev.after_ref.startswith("purpose#") and ev.after_ref.endswith("/9")
    assert "비밀" not in ev.before_ref + ev.after_ref
    assert ex().update_experiment(a, eid, {"purpose": "비밀 본문 123"}, 1, meta()).version == 1  # 같은 값: 버전·감사기록 그대로
    assert len(audit(eid, "experiment.updated")) == 1
    with pytest.raises(StateConflictError):  # 낡은 버전
        ex().update_experiment(a, eid, {"method": "x"}, 0, meta())
    assert view(w, eid)["method"] == ""
    for bad in (None, 5, ["x"]):  # 글자가 아니면 비우지 않고 거부
        with pytest.raises(ValidationFailedError):
            ex().update_experiment(a, eid, {"purpose": bad}, 1, meta())
    assert view(w, eid)["purpose"] == "비밀 본문 123"
    with pytest.raises(ValidationFailedError):
        ex().update_experiment(a, eid, {"conclusion": "가" * 20001}, 1, meta())
    ex().update_experiment(a, eid, {"conclusion": "가" * 20000, "title": ""}, 1, meta())
    sub = ex().submit_experiment(a, eid, 2, meta())  # 모두 비워도 제출된다
    assert sub["status"] == "SUBMITTED" and sub["row_version"] == 3
    with pytest.raises(StateConflictError):
        ex().submit_experiment(a, eid, 3, meta())
    ex().update_experiment(a, eid, {"conclusion": "제출 뒤 수정"}, 3, meta())  # 제출 뒤에도 만든 사람이 고친다
    assert audit(eid, "experiment.submitted") and len(audit(eid, "experiment.updated")) == 3


def test_slots_add_rename_reorder_and_limits(world):
    from apps.core.errors import ValidationFailedError

    w, a = world.writer, actor_for(world.writer)
    eid = make(w, world)
    e = ex().put_slots(a, eid, {"slots": [{"name": "하도"}, {"id": "s1", "name": "상도"}]}, 0, meta())
    assert [s["name"] for s in e["slots"]] == ["하도", "상도"] and e["slots"][1]["id"] == "s1" and e["row_version"] == 1
    assert e["slots"][0]["id"].startswith("s") and len(e["slots"][0]["id"]) == 9
    assert len(audit(eid, "experiment.slots_changed")) == 1
    for bad in ([], [{"name": "x"}] * 7, [{"name": "가" * 51}], [{"id": "zz", "name": "x"}], [{"id": "s1"}, {"id": "s1"}]):
        with pytest.raises(ValidationFailedError):
            ex().put_slots(a, eid, {"slots": bad}, 1, meta())
    assert len(ex().put_slots(a, eid, {"slots": [{"id": "s1", "name": "상도"}]}, 1, meta())["slots"]) == 1  # 빈 칸 삭제


def test_copy_from_and_load_from(world):
    from apps.catalog.models import ExecutionRecord, Experiment
    from apps.core.errors import ValidationFailedError

    w, a = world.writer, actor_for(world.writer)
    src = make(w, world, title="원본")
    ex().update_experiment(a, src, {"purpose": "목적", "method": "방법", "conclusion": "고찰"}, 0, meta())
    ex().put_slots(a, src, {"slots": [{"id": "s1", "name": "상도"}, {"name": "하도"}]}, 1, meta())
    before = view(w, src)
    e = view(w, make(w, world, copy_from=str(src)))
    assert (e["purpose"], e["method"], e["title"], e["conclusion"], e["runs"], e["attachments"]) == ("목적", "방법", "", "", [], [])
    assert [s["name"] for s in e["slots"]] == ["상도", "하도"]
    assert view(w, src) == before  # 원본 불변
    dst = make(w, world)
    out = ex().load_from(a, dst, str(src), 0, meta())
    assert out["slots_kept"] is False and out["experiment"]["purpose"] == "목적"
    with pytest.raises(ValidationFailedError):
        ex().load_from(a, dst, str(dst), 1, meta())
    ExecutionRecord.objects.create(experiment_id=dst, executed_date="2026-04-01", run_no=1, created_by_id=w.id)
    Experiment.objects.filter(id=dst).update(slots=[{"id": "s1", "name": "내것"}])
    out = ex().load_from(a, dst, str(src), 1, meta())
    assert out["slots_kept"] is True and out["experiment"]["slots"] == [{"id": "s1", "name": "내것", "table_id": None}]


# ---- 폐기 (O-34) ----

def test_discard_draft_hides_it_and_keeps_the_record(world, make_user):
    from apps.catalog.models import Experiment
    from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError

    w, a = world.writer, actor_for(world.writer)
    eid = make(w, world)
    with pytest.raises(ValidationFailedError):
        ex().discard_experiment(a, eid, {}, meta())  # 사유 필수
    other = make_user("author2")
    with pytest.raises(NotFoundError):  # 남의 초안은 폐기 시도도 404
        ex().discard_experiment(actor_for(other), eid, {"reason": "x"}, meta())
    m = meta("discard-key")
    r = ex().discard_experiment(a, eid, {"reason": "잘못 만듦"}, m)
    assert r.version == 1 and ex().discard_experiment(a, eid, {"reason": "잘못 만듦"}, m).replayed
    assert Experiment.objects.get(id=eid).status == "VOID"
    assert audit(eid, "experiment.discarded")[0].reason == "잘못 만듦"
    assert ex().list_experiments(a, str(world.project)) == []
    for who in (a, actor_for(world.admin)):
        with pytest.raises(NotFoundError):
            ex().get_experiment(who, eid)
    sid = make(w, world)
    ex().submit_experiment(a, sid, 0, meta())
    with pytest.raises(StateConflictError):
        ex().discard_experiment(a, sid, {"reason": "x"}, meta())
    with pytest.raises(PermissionDeniedError):
        ex().discard_experiment(actor_for(other), sid, {"reason": "x"}, meta())


# ---- AT-108 첨부 ----

def attach_file(user, eid, name="도막.png", data=files.PNG):
    from apps.assets import services as assets
    from apps.jobs.worker import run_until_idle

    a = actor_for(user)
    uid = ex().begin_attachment_upload(a, eid, {"filename": name, "byte_size": len(data)}, meta())
    assets.write_upload_content(a, uid, io.BytesIO(data))
    assets.complete_upload(a, uid, meta())
    run_until_idle()
    return assets.upload_result(a, uid)["version_id"]


def test_attachments_add_once_remove_keeps_original_and_does_not_bump_version(world, make_user, settings):
    from apps.assets.models import AssetVersion
    from apps.assets.services import PayloadTooLargeError, UnsupportedMediaTypeError
    from apps.audit.models import AuditEvent
    from apps.core.errors import NotFoundError, PermissionDeniedError

    w, a = world.writer, actor_for(world.writer)
    eid = make(w, world)
    vid = attach_file(w, eid)
    ex().add_attachment(a, eid, {"asset_version_id": vid}, meta())
    ex().add_attachment(a, eid, {"asset_version_id": vid}, meta())  # 같은 원본 두 번 = 한 줄
    e = view(w, eid)
    assert [(x["filename"], x["asset_version_id"]) for x in e["attachments"]] == [("도막.png", vid)] and e["row_version"] == 0
    assert e["attachments"][0]["scan_state"] == "CLEAN"
    with pytest.raises(UnsupportedMediaTypeError):
        ex().begin_attachment_upload(a, eid, {"filename": "x.exe", "byte_size": 10}, meta())
    settings.ASSET_MAX_BYTES = 10
    with pytest.raises(PayloadTooLargeError):
        ex().begin_attachment_upload(a, eid, {"filename": "x.png", "byte_size": 11}, meta())
    ex().remove_attachment(a, eid, e["attachments"][0]["id"], meta())
    assert view(w, eid)["attachments"] == [] and AssetVersion.objects.filter(id=vid).exists()
    acts = AuditEvent.objects.filter(resource_id=eid, action__startswith="experiment.attachment").order_by("at")
    assert [x.action for x in acts] == ["experiment.attachment_added", "experiment.attachment_removed"]
    other = make_user("author2")
    with pytest.raises(NotFoundError):  # 남의 초안: 업로드 시작부터 404
        ex().begin_attachment_upload(actor_for(other), eid, {"filename": "a.png", "byte_size": 5}, meta())
    ex().submit_experiment(a, eid, 0, meta())
    with pytest.raises(PermissionDeniedError):  # 제출된 남의 실험: 403
        ex().begin_attachment_upload(actor_for(other), eid, {"filename": "a.png", "byte_size": 5}, meta())
