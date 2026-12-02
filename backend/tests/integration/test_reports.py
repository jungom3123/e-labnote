"""T32 — FR-031, FR-005, FR-011, FR-013 / AT-117~AT-120, AT-122, AT-124: 보고서(프로젝트 없는 노트)·번호·발췌·제출 검사."""
import datetime as dt
import importlib

import pytest
from django.db import IntegrityError, transaction

from tests.conftest import actor_for, meta, new_experiment
from tests.integration.test_submission import both_roles, decide, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db
DAY = dt.date(2026, 11, 11)


def notes():
    from apps.notes import services

    return services


def ex():
    from apps.notes import excerpts

    return excerpts


@pytest.fixture(autouse=True)
def _env(settings, tmp_path, monkeypatch):
    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None
    monkeypatch.setattr("apps.notes.services.today_seoul", lambda: DAY)


def initials(user, value):
    from apps.accounts.models import User

    User.objects.filter(id=user.id).update(initials=value)


def create(user, key=None, **data):
    from apps.notes.contracts import DraftCreateInput

    return notes().create_note(actor_for(user), DraftCreateInput(**data), meta(key))


def save(user, view, changes):
    return notes().save_draft(actor_for(user), view.note_id, changes, view.etag, meta())


def draft(user, view):
    return notes().get_draft(actor_for(user), view.note_id)


def exp(user, project, **data):
    from apps.catalog.models import Experiment

    eid = new_experiment(user, project, title="코팅 점도", **data)
    Experiment.objects.filter(id=eid).update(purpose="점도를 낮춘다", method="60도 교반", conclusion="개선됨")
    return eid


def add_runs(eid, cells=()):
    """차시 2개 + 결과 표 열 1개(점도)·셀 값."""
    from apps.catalog.models import ExecutionRecord, Experiment, MeasurementResult, Sample
    from apps.measurements.models import MeasurementItem

    e = Experiment.objects.get(id=eid)
    item = MeasurementItem.objects.create(name="점도", key="점도cp", unit="cP", kind="NUMBER")
    e.extra_item_ids = [str(item.id)]
    e.run_seq = 2
    e.save(update_fields=["extra_item_ids", "run_seq"])
    runs = [ExecutionRecord.objects.create(experiment=e, run_no=n, executed_date="2026-04-01", created_by_id=e.created_by_id) for n in (1, 2)]
    for run, text in zip(runs, cells or ("10.7", "<5")):
        s = Sample.objects.create(experiment=e, execution=run, code=f"R{run.run_no}", is_table=True)
        MeasurementResult.objects.create(sample=s, metric_name="점도", item_id=item.id, unit="cP", value_text=text, value_status="MEASURED")
    return [str(r.id) for r in runs]


def excerpt(user, view, eid, parts=(), run_ids=None, insert_at=None, key=None, version=None, note_id=None):
    return ex().add_excerpt(actor_for(user), note_id or view.note_id, {
        "expected_draft_version": view.draft_version if version is None else version, "experiment_id": str(eid), "parts": list(parts),
        "run_ids": run_ids, "insert_at": insert_at}, meta(key))


def fresh(user, view):
    from apps.notes.contracts import etag_of

    d = notes().get_draft(actor_for(user), view.note_id)
    return type("V", (), {"note_id": view.note_id, "draft_version": d["draft_version"], "etag": etag_of(view.note_id, d["draft_version"])})


def text_of(doc):
    from apps.notes.body import lines

    return "\n".join(lines(doc))


def audit(action):
    from apps.audit.models import AuditEvent

    return list(AuditEvent.objects.filter(action=action).order_by("at"))


# ---- AT-124 계정 이니셜 ----

def test_initials_on_user_create_and_update(world):
    from apps.accounts import services as acc
    from apps.accounts.models import User
    from apps.core.errors import ValidationFailedError

    a = actor_for(world.admin)
    r, _ = acc.create_user(a, "hong", "홍길동", meta(), "hgd")
    assert User.objects.get(id=r.resource_id).initials == "HGD"
    r2, _ = acc.create_user(a, "none", "없음", meta())
    r3, _ = acc.create_user(a, "none2", "없음2", meta())  # 빈 이니셜 여럿은 UNIQUE에 안 걸린다
    assert User.objects.get(id=r2.resource_id).initials == "" == User.objects.get(id=r3.resource_id).initials
    for bad in ("H", "HGDKCS", "H1D", "홍길동"):
        with pytest.raises(ValidationFailedError) as e:
            acc.create_user(a, f"x{bad}", "x", meta(), bad)
        assert e.value.fields == {"initials": "영문 대문자 2~5자로 입력하세요."}
    with pytest.raises(ValidationFailedError) as e:
        acc.create_user(a, "dup", "중복", meta(), "Hgd")
    assert e.value.fields == {"initials": "이미 사용 중인 이니셜이에요."}

    uid = r2.resource_id
    acc.set_initials(a, uid, "hkd", meta("이름 정정"))
    assert User.objects.get(id=uid).initials == "HKD"
    ev = audit("user.initials_changed")
    assert [(x.before_ref, x.after_ref) for x in ev] == [("-", "HKD")]
    acc.set_initials(a, uid, "HKD", meta("같음"))
    assert len(audit("user.initials_changed")) == 1  # 같은 값은 감사기록 없음
    with pytest.raises(ValidationFailedError) as e:
        acc.set_initials(a, uid, "", meta())
    assert e.value.fields == {"initials": "이니셜은 비울 수 없어요."}
    with pytest.raises(ValidationFailedError):  # 비활성 계정의 이니셜도 유일 검사에 든다
        User.objects.filter(id=r.resource_id).update(is_active=False)
        acc.set_initials(a, uid, "HGD", meta())
    acc.set_initials(a, world.admin.id, "ADM", meta())  # Manager 본인 것
    assert User.objects.get(id=world.admin.id).initials == "ADM"
    from apps.core.errors import PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        acc.set_initials(actor_for(world.writer), uid, "ZZZ", meta())


def test_initials_api_and_replay(world, api):
    c = api()
    c.login("admin")
    r = c.post("/api/v1/users", {"login_name": "api-u", "display_name": "API", "initials": "api"}, key="k1")
    assert r.status_code == 201, r.content
    uid = r.json()["data"]["id"]
    users = {u["login_name"]: u for u in c.get("/api/v1/users").json()["data"]}
    assert users["api-u"]["initials"] == "API"
    p = c.patch(f"/api/v1/users/{uid}", {"initials": "apx", "reason": "정정"}, key="k2")
    assert p.status_code == 200 and p.json()["data"]["initials"] == "APX"
    again = c.patch(f"/api/v1/users/{uid}", {"initials": "apx", "reason": "정정"}, key="k2")
    assert again.status_code == 200
    assert c.get("/api/v1/me").json()["data"]["initials"] == users["admin"]["initials"] != ""


# ---- AT-117 이관 ----

def test_migration_forward_moves_old_state(world):
    from apps.catalog.models import Experiment
    from apps.notes.models import Note, NoteExperiment, NoteWorkingCopy

    mig = importlib.import_module("apps.notes.migrations.0005_report")
    sub, drafted = exp(world.writer, world.project), exp(world.writer, world.project, submit=False)
    a, b, c, d = (create(world.writer) for _ in range(4))
    NoteWorkingCopy.objects.filter(note_id=a.note_id).update(primary_experiment_state="LINKED", primary_experiment_id=sub)
    NoteWorkingCopy.objects.filter(note_id=b.note_id).update(primary_experiment_state="LINKED", primary_experiment_id=drafted)
    NoteWorkingCopy.objects.filter(note_id=c.note_id).update(primary_experiment_state="NONE", experiment_none_reason="ONE_OFF")
    from django.apps import apps as live

    mig.forward(live, None)
    mig.forward(live, None)  # 두 번 돌려도 같다
    assert list(NoteExperiment.objects.values_list("note_id", "experiment_id")) == [(a.note_id, sub)]
    assert NoteExperiment.objects.get().excerpts == []
    wc = {x.note_id: x for x in NoteWorkingCopy.objects.all()}
    assert (wc[a.note_id].no_experiments, wc[b.note_id].no_experiments, wc[c.note_id].no_experiments, wc[d.note_id].no_experiments) \
        == (False, False, True, False)
    assert str(wc[b.note_id].primary_experiment_id) == str(drafted)  # 옛 열 값은 남는다
    assert Experiment.objects.get(id=drafted).status == "DRAFT"
    assert notes().get_draft(actor_for(world.writer), a.note_id)["experiments_state"] == "INCLUDED"
    assert notes().get_draft(actor_for(world.writer), b.note_id)["experiments_state"] == "UNSET"
    assert Note.objects.count() == 4


def test_migration_check_unique_stops_on_duplicates(world):
    from django.apps import apps as live

    mig = importlib.import_module("apps.notes.migrations.0005_report")
    mig.check_unique(live, None)  # 겹침 없음
    from apps.notes.models import Note

    with transaction.atomic():
        with pytest.raises(IntegrityError):  # 같은 display_number 두 번째 저장
            Note.objects.create(project=None, seq=99, display_number="DUP-1", author_user=world.writer, responsible_user=world.writer)
            Note.objects.create(project=None, seq=98, display_number="DUP-1", author_user=world.writer, responsible_user=world.writer)


def test_legacy_snapshot_schema1_is_readable(world):
    """옛 개정본(schema 1: primary_experiment·project)이 비교·복사·이력에서 그대로 읽힌다."""
    from apps.notes.clipboard import clipboard_content
    from apps.notes.diff import compare_revisions
    from apps.notes.models import NoteRevision

    v = create(world.writer)
    v = save(world.writer, v, {"title": "옛 노트", "result_summary": "ok", "no_experiments": True})
    rev = submit(world, v)
    r = NoteRevision.objects.get(id=rev.id)
    legacy = {**r.snapshot_json, "schema": 1, "project": {"id": str(world.project), "code": "P1", "name": "합성"},
              "primary_experiment_state": "LINKED", "primary_experiment": {"id": "x", "code": "E-9", "title": "옛 실험"},
              "primary_formulation_state": "NONE", "formulation_none_reason": "ONE_OFF"}
    legacy.pop("experiments", None)
    NoteRevision.objects.filter(id=r.id).update(snapshot_json=legacy)
    out = clipboard_content(actor_for(world.writer), {"note_ids": [str(v.note_id)], "format": "TEXT", "revision_id": str(r.id)}, meta())
    assert "E-9" in out["items"][0]["text"]
    compare_revisions(actor_for(world.writer), r.id, r.id)


# ---- AT-118 만들기·번호 ----

def test_create_report_without_project_and_numbering(world, make_user):
    initials(world.writer, "HGD")
    other = make_user("kcs-user", initials="KCS")
    first, second = create(world.writer), create(world.writer, work_date=dt.date(2025, 1, 1))
    d1, d2 = draft(world.writer, first), draft(world.writer, second)
    assert d1["project_id"] is None and d1["project_code"] is None and d1["project_name"] is None
    assert d1["display_number"] == "HGD-261111-1" and d2["display_number"] == "HGD-261111-2"
    assert d2["work_date"] == "2025-01-01"  # 업무일과 번호 날짜는 별개
    assert draft(other, create(other))["display_number"] == "KCS-261111-1"
    assert (d1["experiments_state"], d1["no_experiments"], d1["experiments"], d1["name"]) == ("UNSET", False, [], "(제목 없음)_V1")
    assert "primary_experiment_state" not in d1 and "primary_formulation" not in d1


def test_numbering_next_day_restarts_and_same_key_replays(world, monkeypatch):
    initials(world.writer, "HGD")
    a = create(world.writer, key="same")
    b = create(world.writer, key="same")
    assert a.note_id == b.note_id
    monkeypatch.setattr("apps.notes.services.today_seoul", lambda: DAY + dt.timedelta(days=1))
    assert draft(world.writer, create(world.writer))["display_number"] == "HGD-261112-1"


def test_numbering_skips_taken_number_and_initials_change_keeps_old(world, make_user):
    from apps.notes.models import Note

    initials(world.writer, "HGD")
    Note.objects.create(project=None, seq=0, display_number="HGD-261111-1", author_user=world.writer, responsible_user=world.writer)
    v = create(world.writer)
    assert draft(world.writer, v)["display_number"] == "HGD-261111-2"
    initials(world.writer, "HKD")
    assert draft(world.writer, v)["display_number"] == "HGD-261111-2"
    assert draft(world.writer, create(world.writer))["display_number"] == "HKD-261111-1"
    # 이니셜을 넘겨받은 다른 계정이 같은 날 만들면 번호가 이어진다(카운터 키 = 이니셜)
    heir = make_user("heir", initials="")
    initials(world.writer, "ZZZ")
    initials(heir, "HKD")
    assert draft(heir, create(heir))["display_number"] == "HKD-261111-2"


def test_no_initials_blocks_creation_only(world):
    from apps.core.errors import ValidationFailedError
    from apps.notes.models import Note, ReportCounter

    v = create(world.writer)
    save(world.writer, v, {"title": "이미 있는 초안", "result_summary": "x", "no_experiments": True})
    initials(world.writer, "")
    n = Note.objects.count()
    with pytest.raises(ValidationFailedError) as e:
        create(world.writer)
    assert e.value.fields == {"initials": "이니셜이 없어 보고서 번호를 만들 수 없어요. 관리자에게 이니셜 지정을 요청하세요."}
    assert Note.objects.count() == n and not ReportCounter.objects.filter(initials="").exists()
    cur = fresh(world.writer, v)
    assert submit(world, cur).version == 1  # 이미 있는 초안의 제출은 이니셜과 무관


def test_save_empty_no_experiments_and_old_keys(world):
    from apps.core.errors import ValidationFailedError

    v = create(world.writer)
    v = save(world.writer, v, {})
    v = save(world.writer, v, {"no_experiments": True})
    assert draft(world.writer, v)["experiments_state"] == "NONE"
    with pytest.raises(ValidationFailedError) as e:
        save(world.writer, fresh(world.writer, v), {"primary_experiment_state": "NONE"})
    assert e.value.fields == {"primary_experiment_state": "수정할 수 없는 항목이에요."}
    # 결과 상태 칸은 없앴다(A-123): 보내면 거부, 초안에도 없다
    with pytest.raises(ValidationFailedError) as e:
        save(world.writer, fresh(world.writer, v), {"result_status": "DONE"})
    assert e.value.fields == {"result_status": "수정할 수 없는 항목이에요."}
    assert "result_status" not in draft(world.writer, v)


def test_approver_cannot_create(world):
    from apps.core.errors import PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        create(world.reviewer)


def test_old_note_in_archived_project_still_409(world):
    from apps.core.errors import StateConflictError
    from apps.notes.models import Note
    from apps.projects.models import Project

    v = create(world.writer)
    Note.objects.filter(id=v.note_id).update(project_id=world.project, seq=1)
    Project.objects.filter(id=world.project).update(status="ARCHIVED")
    with pytest.raises(StateConflictError):
        save(world.writer, v, {"title": "x"})


# ---- AT-119 발췌 ----

def test_build_blocks_unit(world):
    from apps.catalog.experiments import get_experiment

    eid = exp(world.writer, world.project)
    runs = add_runs(eid)
    view = get_experiment(actor_for(world.writer), eid)
    at = dt.datetime(2026, 11, 11, 14, 2)
    blocks = ex().build_blocks(view, ["purpose", "method", "formulations", "results", "conclusion"], [runs[0]], at, "홍길동")
    from apps.notes.body import lines, validate

    validate({"type": "doc", "content": blocks})
    out = lines({"type": "doc", "content": blocks})
    code = view["code"]
    assert out[0] == f"### {code} 코팅 점도"
    assert out[1] == f"출처: 실험 {code} (No.1) · 발췌 2026-11-11 14:02 · 홍길동"
    assert out[2:4] == ["[목적]", "점도를 낮춘다"] and out[4:6] == ["[방법 및 조건]", "60도 교반"]
    assert "[배합]" in out and f"| {code}#1 | — |" in out
    assert "| No. | 점도 (cP) |" in out and f"| {code}#1 | 10.7 |" in out and not any("<5" in x for x in out)
    assert out[-2:] == ["[고찰 및 결론]", "개선됨"]
    # 행을 안 골랐으면 괄호 없음·전 행, 빈 부분은 건너뜀
    all_rows = ex().build_blocks({**view, "purpose": ""}, ["purpose", "results"], None, at, "홍길동")
    txt = lines({"type": "doc", "content": all_rows})
    assert txt[1] == f"출처: 실험 {code} · 발췌 2026-11-11 14:02 · 홍길동" and "[목적]" not in txt and f"| {code}#2 | <5 |" in txt
    legacy = ex().build_blocks({**view, "code": "T260401", "project_code": "PAM"}, [], None, at, "홍")
    assert lines({"type": "doc", "content": legacy})[0] == "### PAM · T260401 코팅 점도"


def test_add_excerpt_across_projects_and_visibility(world, make_user):
    from apps.core.errors import NotFoundError, ValidationFailedError
    from apps.projects.contracts import ProjectInput
    from apps.projects.services import create_project

    other = create_project(actor_for(world.admin), ProjectInput("Q2", "다른"), meta())
    e1, e2 = exp(world.writer, world.project), exp(world.writer, other)
    mine = exp(world.writer, world.project, submit=False)
    v = create(world.writer)
    v = fresh(world.writer, excerpt(world.writer, v, e1, ["purpose"]))
    v = fresh(world.writer, excerpt(world.writer, v, e2, []))
    d = draft(world.writer, v)
    assert {x["project_code"] for x in d["experiments"]} == {"P1", "Q2"} and d["experiments_state"] == "INCLUDED"
    with pytest.raises(ValidationFailedError) as e:
        excerpt(world.writer, v, mine, ["purpose"])
    assert e.value.fields == {"experiment_id": "제출한 실험만 넣을 수 있어요."}
    stranger = make_user("stranger")
    theirs = exp(stranger, world.project, submit=False)
    import uuid

    for bad in (theirs, uuid.uuid4()):
        with pytest.raises(NotFoundError):
            excerpt(world.writer, v, bad, [])
    assert draft(world.writer, v)["draft_version"] == d["draft_version"]  # 무변화


def test_add_excerpt_inserts_at_position_and_text_is_plain_body(world):
    eid = exp(world.writer, world.project)
    v = create(world.writer)
    v = save(world.writer, v, {"body_json": {"type": "doc", "content": [
        {"type": "paragraph", "content": [{"type": "text", "text": "앞"}]}, {"type": "paragraph", "content": [{"type": "text", "text": "뒤"}]}]}})
    v = excerpt(world.writer, v, eid, ["purpose"], insert_at=1)
    lines_ = text_of(draft(world.writer, v)["body_json"]).split("\n")
    assert lines_[0] == "앞" and lines_[-1] == "뒤" and "[목적]" in lines_
    # 넣은 블록의 글을 고쳐 저장해도 되고 excerpts 기록은 그대로(A-83)
    body = draft(world.writer, v)["body_json"]
    body["content"][1]["content"][0]["text"] += " (수정)"
    v = save(world.writer, fresh(world.writer, v), {"body_json": body})
    d = draft(world.writer, v)
    assert "(수정)" in text_of(d["body_json"]) and len(d["experiments"][0]["excerpts"]) == 1
    # 같은 실험 다시 → 연결 1건·기록 2건
    v = excerpt(world.writer, fresh(world.writer, v), eid, ["method"], insert_at=None)
    d = draft(world.writer, v)
    assert len(d["experiments"]) == 1 and len(d["experiments"][0]["excerpts"]) == 2
    assert d["experiments"][0]["excerpts"][1]["parts"] == ["method"]
    from apps.core.errors import ValidationFailedError

    for bad in (-1, True):
        with pytest.raises(ValidationFailedError) as e:
            excerpt(world.writer, fresh(world.writer, v), eid, ["purpose"], insert_at=bad)
        assert e.value.fields == {"insert_at": "본문 범위를 벗어났어요."}


def test_empty_parts_links_only_and_clears_no_experiments(world):
    eid = exp(world.writer, world.project)
    v = create(world.writer)
    v = save(world.writer, v, {"no_experiments": True})
    before = draft(world.writer, v)["body_json"]
    v = excerpt(world.writer, v, eid, [])
    d = draft(world.writer, v)
    assert d["body_json"] == before and d["no_experiments"] is False and d["experiments"][0]["excerpts"][0]["parts"] == []
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError) as e:
        save(world.writer, fresh(world.writer, v), {"no_experiments": True})
    assert e.value.fields == {"no_experiments": "포함한 실험을 먼저 빼세요."}


def test_excerpt_validation_errors(world):
    from apps.core.errors import ValidationFailedError

    e1, e2 = exp(world.writer, world.project), exp(world.writer, world.project)
    runs2 = add_runs(e2)
    v = create(world.writer)
    for parts, fields in ((["bogus"], {"parts": "모르는 항목이에요."}), (["purpose", "purpose"], {"parts": "같은 항목이 두 번 들어 있어요."})):
        with pytest.raises(ValidationFailedError) as e:
            excerpt(world.writer, v, e1, parts)
        assert e.value.fields == fields
    with pytest.raises(ValidationFailedError) as e:
        excerpt(world.writer, v, e1, ["results"], run_ids=runs2[:1])  # 남의 실험 행
    assert e.value.fields == {"run_ids": "이 실험의 행이 아니에요."}


def test_excerpt_too_large_changes_nothing(world, monkeypatch):
    from apps.core.errors import ValidationFailedError

    eid = exp(world.writer, world.project)
    v = create(world.writer)
    monkeypatch.setattr("apps.notes.services.MAX_BODY_BYTES", 50)
    with pytest.raises(ValidationFailedError) as e:
        excerpt(world.writer, v, eid, ["purpose"])
    assert e.value.fields == {"body_json": "본문 형식·크기를 확인하세요."}
    d = draft(world.writer, v)
    assert d["draft_version"] == 0 and d["experiments"] == []


def test_excerpt_stale_version_idempotency_and_state(world):
    from apps.core.errors import DomainError, IdempotencyMismatchError

    eid = exp(world.writer, world.project)
    v = create(world.writer)
    first = excerpt(world.writer, v, eid, ["purpose"], key="k")
    again = excerpt(world.writer, v, eid, ["purpose"], key="k")  # 재전송은 블록을 두 번 넣지 않는다
    assert first.draft_version == again.draft_version == 1
    assert text_of(draft(world.writer, first)["body_json"]).count("[목적]") == 1
    with pytest.raises(IdempotencyMismatchError):
        excerpt(world.writer, v, eid, ["method"], key="k")
    with pytest.raises(DomainError) as e:
        excerpt(world.writer, v, eid, ["method"])  # 낡은 버전
    assert e.value.code == "DRAFT_VERSION_CONFLICT" and draft(world.writer, first)["draft_version"] == 1


def test_excerpt_attachments_and_later_experiment_change(world):
    from apps.catalog import experiments
    from apps.catalog.models import Experiment
    from apps.notes.models import DraftAttachment
    from tests.integration.test_experiments import attach_file

    eid = exp(world.writer, world.project)
    vid = attach_file(world.writer, eid)
    experiments.add_attachment(actor_for(world.writer), eid, {"asset_version_id": vid, "caption": "원본"}, meta())
    v = create(world.writer)
    v = excerpt(world.writer, v, eid, ["purpose", "attachments"])
    v = excerpt(world.writer, fresh(world.writer, v), eid, ["attachments"])
    atts = list(DraftAttachment.objects.filter(note_id=v.note_id))
    assert len(atts) == 1 and str(atts[0].asset_version_id) == vid and atts[0].caption.startswith(exp_code(eid))
    Experiment.objects.filter(id=eid).update(purpose="바뀐 목적")
    body = text_of(draft(world.writer, v)["body_json"])
    assert "점도를 낮춘다" in body and "바뀐 목적" not in body


def test_remove_experiment(world):
    from apps.core.errors import NotFoundError

    eid = exp(world.writer, world.project)
    v = create(world.writer)
    v = excerpt(world.writer, v, eid, ["purpose"])
    body = draft(world.writer, v)["body_json"]
    ex().remove_experiment(actor_for(world.writer), v.note_id, eid, meta())
    d = draft(world.writer, v)
    assert d["experiments"] == [] and d["experiments_state"] == "UNSET" and d["body_json"] == body and d["draft_version"] == 1
    with pytest.raises(NotFoundError):
        ex().remove_experiment(actor_for(world.writer), v.note_id, eid, meta())
    assert len(audit("note.excerpted")) == 1 and len(audit("note.experiment_removed")) == 1
    assert audit("note.excerpted")[0].after_ref.startswith(exp_code(eid))


def exp_code(eid):
    from apps.catalog.models import Experiment

    return Experiment.objects.get(id=eid).code


# ---- AT-120 제출 검사·스냅샷·이름 ----

def test_submit_requires_experiment_state(world):
    from apps.core.errors import ValidationFailedError

    v = create(world.writer)
    v = save(world.writer, v, {"title": "보고", "result_summary": "요약"})
    with pytest.raises(ValidationFailedError) as e:
        submit(world, v)
    assert e.value.fields == {"experiments": "실험을 하나 이상 넣거나 ‘실험 없음’을 선택하세요."}
    v = save(world.writer, v, {"no_experiments": True})
    assert submit(world, v).version == 1  # 배합번호 없이도 제출된다


def test_submit_with_experiment_snapshot_schema2_and_amend_name(world):
    from apps.notes.models import NoteRevision

    eid = exp(world.writer, world.project)
    v = create(world.writer)
    v = excerpt(world.writer, v, eid, ["purpose"])
    v = save(world.writer, fresh(world.writer, v), {"title": "코팅 점도 정리", "result_summary": "요약"})
    rev = submit(world, v)
    r = NoteRevision.objects.get(id=rev.id)
    s = r.snapshot_json
    assert s["schema"] == 2 and s["project"] is None and s["name"] == "코팅 점도 정리_V1" and s["no_experiments"] is False
    assert s["experiments"][0]["code"] == exp_code(eid) and s["experiments"][0]["project"]["code"] == "P1"
    assert s["experiments"][0]["excerpts"][0]["parts"] == ["purpose"]
    assert "primary_experiment" not in s and "primary_formulation_state" not in s
    from apps.catalog.models import Experiment

    Experiment.objects.filter(id=eid).update(purpose="고침")
    assert NoteRevision.objects.get(id=rev.id).snapshot_hash == r.snapshot_hash
    # 승인 → 정정 → 재제출: 같은 노트·같은 번호·V2, V1은 그대로
    review = world.reviewer
    from apps.reviews.models import ReviewRequest

    decide(world, ReviewRequest.objects.get(note_revision_id=rev.id).id, rev.id)
    from apps.notes import submission

    amended = submission.start_amendment(actor_for(world.writer), v.note_id, rev.id, meta("정정"))
    d = notes().get_draft(actor_for(world.writer), v.note_id)
    assert d["name"] == "코팅 점도 정리_V2" and d["experiments_state"] == "INCLUDED"
    cur = fresh(world.writer, amended)
    rev2 = submit(world, cur)
    revs = notes().list_revisions(actor_for(world.writer), v.note_id)
    assert [x["name"] for x in revs] == ["코팅 점도 정리_V1", "코팅 점도 정리_V2"] and rev2.version == 2


def test_defense_check_rejects_unsubmitted_experiment(world):
    from apps.core.errors import ValidationFailedError
    from apps.notes.models import NoteExperiment

    mine = exp(world.writer, world.project, submit=False)
    v = create(world.writer)
    v = save(world.writer, v, {"title": "보고", "result_summary": "요약"})
    NoteExperiment.objects.create(note_id=v.note_id, experiment_id=mine, added_by_id=world.writer.id)
    with pytest.raises(ValidationFailedError) as e:
        submit(world, v)
    assert e.value.fields["experiments"].startswith("제출되지 않은 실험이 들어 있어요: ")


def test_report_name_pure():
    from apps.notes.services import report_name

    assert report_name("", 1) == "(제목 없음)_V1" and report_name(" 제목 ", 3) == "제목_V3"


def test_copy_is_new_report_with_experiments_only(world):
    from apps.catalog.models import Experiment
    from apps.core.errors import ValidationFailedError
    from apps.notes.copies import copy_note
    from apps.notes.models import NoteExperiment

    eid = exp(world.writer, world.project)
    v = create(world.writer)
    v = excerpt(world.writer, v, eid, ["purpose"])
    v = save(world.writer, fresh(world.writer, v), {"title": "원본", "result_summary": "요약"})
    submit(world, v)
    initials(world.writer, "HGD")
    w = actor_for(world.writer)
    with pytest.raises(ValidationFailedError):
        copy_note(w, v.note_id, {"mode": "NEW_EXPERIMENT", "items": ["formulation"]}, meta())
    out = copy_note(w, v.note_id, {"mode": "FOLLOW_UP", "items": ["title", "experiments"]}, meta())
    assert out.note_id != v.note_id
    d = notes().get_draft(w, out.note_id)
    assert d["project_id"] is None and d["display_number"].startswith("HGD-261111-")
    link = NoteExperiment.objects.get(note_id=out.note_id)
    assert str(link.experiment_id) == str(eid) and link.excerpts == []
    assert Experiment.objects.count() >= 1


# ---- AT-122 목록·찾기·인계·내보내기·검색 ----

def test_list_reports_filters(world):
    from apps.core.errors import ValidationFailedError
    from zoneinfo import ZoneInfo
    from apps.notes.models import Note

    eid = exp(world.writer, world.project)
    mine = create(world.writer)
    mine = save(world.writer, mine, {"title": "내 초안", "result_summary": "x", "no_experiments": True})
    done = create(world.writer)
    done = excerpt(world.writer, done, eid, ["purpose"])
    done = save(world.writer, fresh(world.writer, done), {"title": "확정 후보", "result_summary": "점도 정리"})
    submit(world, done)
    # created_at은 실제 시각이라 DAY와 맞춰 고정한다(날짜가 지나도 깨지지 않게)
    Note.objects.filter(id=done.note_id).update(created_at=dt.datetime(2026, 11, 11, 12, 0, tzinfo=ZoneInfo("Asia/Seoul")))
    voided = create(world.writer)
    Note.objects.filter(id=voided.note_id).update(lifecycle_state="VOID")
    reader = actor_for(world.reviewer)
    rows = notes().list_reports(reader, {})
    assert [r["title"] for r in rows] == ["확정 후보"] and rows[0]["name"] == "확정 후보_V1" and rows[0]["revision_no"] == 1
    assert rows[0]["created_date"] == DAY.isoformat() and rows[0]["author"]["display_name"]
    assert rows[0]["submitted_at"]  # 보고서 찾기의 제출한 날(T56)
    mine_rows = notes().list_reports(actor_for(world.writer), {})
    assert next(r for r in mine_rows if r["title"] == "내 초안")["submitted_at"] is None
    assert {r["title"] for r in mine_rows} == {"내 초안", "확정 후보"} and next(r for r in mine_rows if r["title"] == "내 초안")["has_my_draft"]
    assert [r["title"] for r in notes().list_reports(actor_for(world.writer), {"scope": "mine"})] and \
        len(notes().list_reports(reader, {"scope": "mine"})) == 0
    assert [r["title"] for r in notes().list_reports(reader, {"q": "확정"})] == ["확정 후보"]
    assert [r["title"] for r in notes().list_reports(reader, {"q": "점도를 낮춘다"})] == ["확정 후보"]  # 발췌해 넣은 본문 글자
    assert notes().list_reports(reader, {"q": "내 초안"}) == []  # 남의 초안은 글자로도 안 걸린다
    assert len(notes().list_reports(reader, {"author_id": str(world.writer.id)})) == 1
    assert notes().list_reports(reader, {"author_id": str(world.reviewer.id)}) == []
    assert len(notes().list_reports(reader, {"date_from": "2026-11-11", "date_to": "2026-11-11"})) == 1

    Note.objects.filter(id=done.note_id).update(created_at=dt.datetime(2026, 11, 10, 23, 59, tzinfo=ZoneInfo("Asia/Seoul")))
    assert notes().list_reports(reader, {"date_from": "2026-11-11"}) == [] and len(notes().list_reports(reader, {"date_to": "2026-11-10"})) == 1
    with pytest.raises(ValidationFailedError) as e:
        notes().list_reports(reader, {"date_from": "내일"})
    assert e.value.fields == {"date_from": "날짜 형식을 확인하세요."}
    with pytest.raises(ValidationFailedError) as e:
        notes().list_reports(reader, {"author_id": "x"})
    assert "author_id" in e.value.fields


def test_list_api_ignores_project_and_work_date(world, api):
    c = api()
    c.login("writer")
    v = c.post("/api/v1/notes", {"project_id": str(world.project), "work_date": "2020-01-01"}, key="n1")
    assert v.status_code == 201, v.content
    assert v.json()["data"]["draft"]["project_id"] is None
    r = c.get(f"/api/v1/notes?project_id={world.project}&work_date=2030-01-01")
    assert r.status_code == 200 and len(r.json()["data"]["items"]) == 1
    bad = c.get("/api/v1/notes?date_from=내일")
    assert bad.status_code == 422


def test_handover_without_project(world, make_user):
    from apps.core.errors import PermissionDeniedError

    v = create(world.writer)
    save(world.writer, v, {"title": "비밀 제목"})
    out = notes().list_handover(actor_for(world.admin), None)
    row = next(n for n in out["notes"] if n["note_id"] == str(v.note_id))
    assert "title" not in row and row["author"]["id"] == str(world.writer.id) and out["candidates"]
    with pytest.raises(PermissionDeniedError):
        notes().list_handover(actor_for(world.writer), None)
    heir = make_user("heir2")
    notes().transfer_responsibility(actor_for(world.admin), v.note_id, heir.id, meta("퇴사"))
    save(heir, fresh(heir, v), {"title": "인계 후"})


def test_export_search_and_review_for_projectless(world, tmp_path):
    from apps.exports.contracts import ExportInput
    from apps.exports.services import create_export
    from apps.notes.models import NoteRevision
    from apps.search.contracts import SearchQuery
    from apps.search.services import search_records

    eid = exp(world.writer, world.project)
    v = create(world.writer)
    v = excerpt(world.writer, v, eid, [])
    v = save(world.writer, fresh(world.writer, v), {"title": "내보내기 대상", "result_summary": "요약"})
    rev = submit(world, v)
    found = search_records(actor_for(world.reviewer), SearchQuery(q=exp_code(eid)))
    assert any(i["note_id"] == str(v.note_id) for i in found.items)  # 포함한 실험번호로 보고서가 걸린다
    assert not any(i["note_id"] == str(v.note_id) for i in search_records(actor_for(world.reviewer), SearchQuery(q="요약", project_id=world.project)).items)
    job = create_export(actor_for(world.admin), ExportInput("NOTE", v.note_id), meta())
    assert job.job_id
    from apps.comments.contracts import CommentInput
    from apps.comments.services import add_comment

    assert add_comment(actor_for(world.reviewer), v.note_id, CommentInput("의견"), meta())
    assert NoteRevision.objects.get(id=rev.id).snapshot_json["project"] is None
    from apps.reviews import services as rv

    assert rv.list_my_reviews(actor_for(world.reviewer))[0]["project_code"] == ""
    assert notes().list_reviewers(actor_for(world.writer))[0]["login_name"] == "reviewer"


# ---- 리뷰 후속 (clamp·잠금·재생·열 제한·감사·한계값·경쟁·has_my_draft·diff) ----

def test_insert_at_clamps_above_length_and_is_ignored_for_empty_parts(world):
    from apps.core.errors import ValidationFailedError

    eid = exp(world.writer, world.project)
    v = create(world.writer)
    v = excerpt(world.writer, v, eid, ["purpose"], insert_at=999)  # 맨 끝 빈 문단 때문에 클라이언트가 하나 더 센 경우
    assert "[목적]" in text_of(draft(world.writer, v)["body_json"])
    v = excerpt(world.writer, fresh(world.writer, v), eid, [], insert_at=-5)  # 목록에만 넣기는 위치를 보지 않는다
    with pytest.raises(ValidationFailedError) as e:
        excerpt(world.writer, fresh(world.writer, v), eid, ["method"], insert_at=-1)
    assert e.value.fields == {"insert_at": "본문 범위를 벗어났어요."}


def test_excerpt_replay_after_submit_and_removal_blocked_after_submit(world):
    from apps.core.errors import StateConflictError

    eid = exp(world.writer, world.project)
    v = create(world.writer)
    first = excerpt(world.writer, v, eid, ["purpose"], key="r1")
    cur = save(world.writer, fresh(world.writer, first), {"title": "t", "result_summary": "s"})
    submit(world, cur)
    again = excerpt(world.writer, v, eid, ["purpose"], key="r1")  # 저장된 결과를 돌려준다
    assert text_of(draft(world.writer, again)["body_json"]).count("[목적]") == 1
    with pytest.raises(StateConflictError):
        excerpt(world.writer, v, eid, ["method"], key="r2", version=cur.draft_version)
    with pytest.raises(StateConflictError):
        ex().remove_experiment(actor_for(world.writer), v.note_id, eid, meta())


def test_list_reports_limits_and_has_my_draft_after_handover(world, make_user):
    from apps.core.errors import ValidationFailedError

    v = create(world.writer)
    save(world.writer, v, {"title": "인계 대상"})
    heir = make_user("heir3")
    notes().transfer_responsibility(actor_for(world.admin), v.note_id, heir.id, meta("퇴사"))
    assert notes().list_reports(actor_for(world.writer), {})[0]["has_my_draft"] is False
    assert notes().list_reports(actor_for(heir), {})[0]["has_my_draft"] is True
    for p in ({"date_to": "9999-12-31"}, {"q": "x" * 201}):
        with pytest.raises(ValidationFailedError):
            notes().list_reports(actor_for(heir), p)


def test_create_user_initials_race_is_422(world, monkeypatch):
    from apps.accounts import services as acc
    from apps.accounts.models import User
    from apps.core.errors import ValidationFailedError

    monkeypatch.setattr(acc, "_clean_initials", lambda raw, exclude_id=None: str(raw).upper())  # 사전 검사를 통과한 뒤 DB UNIQUE가 막는 경쟁
    with pytest.raises(ValidationFailedError) as e:
        acc.create_user(actor_for(world.admin), "race", "경쟁", meta(), User.objects.get(login_name="writer").initials)
    assert "initials" in e.value.fields


def test_audit_hides_unsubmitted_note_events_from_others(world, make_user):
    from apps.audit import queries

    v = create(world.writer)
    save(world.writer, v, {"title": "비공개"})
    seen = lambda u: {e["resource_id"] for e in queries.list_events(actor_for(u), {})}
    assert str(v.note_id) in seen(world.writer)
    assert str(v.note_id) not in seen(world.admin)
    sub = create(world.writer)
    submit(world, save(world.writer, sub, {"title": "공개", "result_summary": "s", "no_experiments": True}))
    assert str(sub.note_id) in seen(world.admin)


def test_diff_between_schema1_and_schema2_has_no_fake_changes(world):
    from apps.notes.diff import compare_revisions
    from apps.notes.models import NoteRevision

    v = create(world.writer)
    rev = submit(world, save(world.writer, v, {"title": "같음", "result_summary": "s", "no_experiments": True}))
    r2 = NoteRevision.objects.get(id=rev.id)
    old = {**r2.snapshot_json, "schema": 1, "primary_experiment_state": "NONE", "primary_formulation_state": "LINKED",
           "primary_formulation": {"code": "F-1", "version_no": 1}}
    old.pop("experiments")
    old.pop("no_experiments")
    NoteRevision.objects.filter(id=r2.id).update(snapshot_json=old)
    r1 = NoteRevision.objects.get(id=r2.id)
    new = NoteRevision(note_id=r1.note_id, revision_no=2, snapshot_json={**{k: x for k, x in old.items() if not k.startswith("primary_")}, "schema": 2, "experiments": [], "no_experiments": True}, snapshot_hash="x",
                       submitted_by_id=world.writer.id)
    new.save()
    names = {f["field"] for f in compare_revisions(actor_for(world.writer), r1.id, new.id)["fields"]}
    assert names == set()  # 옛 대표 실험 없음 == 새 실험 없음, 대표 배합은 schema 2에 없으므로 비교하지 않는다


def test_user_handover_lists_only_that_users_drafts_without_content(world, make_user, api):
    from apps.core.errors import PermissionDeniedError
    from tests.integration.test_submission import as_legacy_note

    mine = create(world.writer)
    save(world.writer, mine, {"title": "비공개 초안 제목"})
    old = create(world.writer)
    as_legacy_note(old.note_id, world.project)  # 프로젝트 있는 옛 노트도 나온다
    other = create(world.admin)
    out = notes().list_user_handover(actor_for(world.admin), world.writer.id)
    ids = {n["note_id"] for n in out["notes"]}
    assert str(mine.note_id) in ids and str(old.note_id) in ids and str(other.note_id) not in ids
    assert "비공개 초안 제목" not in str(out) and out["candidates"]
    assert next(n for n in out["notes"] if n["note_id"] == str(mine.note_id))["project_code"] is None
    with pytest.raises(PermissionDeniedError):
        notes().list_user_handover(actor_for(world.writer), world.writer.id)

    a = api()
    a.login("admin")
    assert a.get(f"/api/v1/users/{world.writer.id}/handover").json()["data"]["notes"]
    roles = a.get("/api/v1/roles").json()["data"]["users"]
    assert next(u for u in roles if u["id"] == str(world.writer.id))["handover_count"] == 2
    heir = make_user("heir3")
    notes().transfer_responsibility(actor_for(world.admin), mine.note_id, heir.id, meta("퇴사"))
    roles = a.get("/api/v1/roles").json()["data"]["users"]
    assert next(u for u in roles if u["id"] == str(world.writer.id))["handover_count"] == 1
