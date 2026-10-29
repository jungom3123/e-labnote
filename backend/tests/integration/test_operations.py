"""T13 — FR-018, FR-019, NFR-007, NFR-008 / AT-044, AT-046. 새 환경 실제 복원(AT-045)은 ops/restore/test_restore.sh."""
import datetime as dt
import io
import json

import pytest
from django.utils import timezone

from tests import files
from tests.conftest import actor_for, meta

pytestmark = pytest.mark.django_db


@pytest.fixture
def env(make_user, settings, tmp_path):
    settings.ASSET_ROOT = tmp_path / "assets"
    settings.ASSET_SCAN_COMMAND = None
    admin = make_user("admin", admin=True)
    return type("E", (), {"admin": admin, "tmp": tmp_path})


def ops():
    from apps.operations import services

    return services


def card(dash, key):
    return next(c for c in dash["cards"] if c["key"] == key)


def upload(user, data=b"bytes", name="a.txt"):
    from apps.assets import services as assets
    from apps.assets.contracts import UploadInput
    from apps.catalog.services import create_collection
    from apps.jobs.worker import run_until_idle

    a = actor_for(user)
    coll = create_collection(a, {"scope": "PERSONAL", "name": "원본"}, meta())
    uid = assets.begin_upload(a, UploadInput(coll, name, len(data)), meta())
    assets.write_upload_content(a, uid, io.BytesIO(data))
    assets.complete_upload(a, uid, meta())
    run_until_idle()
    return assets.upload_result(a, uid)


def test_dashboard_requires_operations_grant(env, make_user):
    from apps.core.errors import PermissionDeniedError

    with pytest.raises(PermissionDeniedError):
        ops().collect_operations(actor_for(make_user()))


def test_unchecked_is_never_shown_as_ok(env):
    dash = ops().collect_operations(actor_for(env.admin))
    assert card(dash, "db")["status"] == "OK" and card(dash, "storage")["status"] == "OK"
    for key in ("backup", "restore_drill", "worker", "clock"):
        assert card(dash, key)["status"] == "UNCHECKED", key
    assert dash["overall"] != "OK"


def test_worker_heartbeat_and_stale_jobs(env):
    from apps.jobs.models import BackgroundJob
    from apps.jobs.worker import run_until_idle

    run_until_idle()  # 하트비트 기록
    assert card(ops().collect_operations(actor_for(env.admin)), "worker")["status"] == "OK"
    from apps.operations.models import WorkerHeartbeat

    WorkerHeartbeat.objects.update(last_seen=timezone.now() - dt.timedelta(minutes=10))
    BackgroundJob.objects.create(kind="asset.scan", unique_key="old", status="QUEUED", run_after=timezone.now())
    w = card(ops().collect_operations(actor_for(env.admin)), "worker")
    assert w["status"] == "WARN" and w["detail"]["queued"] == 1


def test_worker_metrics_seconds(env):
    from apps.jobs.models import BackgroundJob
    from apps.jobs.worker import run_until_idle
    from apps.operations.models import WorkerHeartbeat

    run_until_idle()
    WorkerHeartbeat.objects.update(last_seen=timezone.now() - dt.timedelta(minutes=10))
    BackgroundJob.objects.create(kind="asset.scan", unique_key="old", status="QUEUED", run_after=timezone.now())
    m = card(ops().collect_operations(actor_for(env.admin)), "worker")["metrics"]
    assert m["queued"] == 1 and m["running"] == 0 and m["retry_wait"] == 0 and m["failed"] == 0
    assert m["oldest_waiting_seconds"] >= 0 and m["heartbeat_age_seconds"] >= 600


def test_db_card_reports_latency_median(env):
    c = card(ops().collect_operations(actor_for(env.admin)), "db")
    assert c["status"] == "OK" and c["metrics"]["samples"] == 5
    assert isinstance(c["metrics"]["query_ms"], float) and 0 <= c["metrics"]["query_ms"] < 1000


def test_db_card_warns_when_slow(env, monkeypatch):
    ticks = iter(i * 0.3 for i in range(1000))  # 호출마다 0.3초씩 흐르는 시계
    monkeypatch.setattr(ops().time, "perf_counter", lambda: next(ticks))
    c = card(ops().collect_operations(actor_for(env.admin)), "db")
    assert c["status"] == "WARN" and c["metrics"]["query_ms"] > 200


def test_storage_card_reports_probe_ms(env):
    c = card(ops().collect_operations(actor_for(env.admin)), "storage")
    assert c["status"] == "OK" and "읽기" in c["message"]
    assert c["metrics"]["write_ms"] >= 0 and c["metrics"]["read_ms"] >= 0


def test_capacity_metrics_volumes_and_volume(env):
    upload(env.admin)
    c = card(ops().collect_operations(actor_for(env.admin)), "capacity")
    assert c["metrics"]["volume"] == {"notes": 0, "asset_versions": 1, "asset_bytes": 5}
    assert c["metrics"]["volumes"]
    for v in c["metrics"]["volumes"]:
        assert v["used_bytes"] + c["detail"][v["name"]]["free_bytes"] == v["total_bytes"]
        assert 0 <= v["used_ratio"] <= 1


def test_restore_drill_older_than_quarter_is_warn(env):
    from apps.operations.models import RestoreDrill

    ops().record_restore_drill("set-z", {"status": "SUCCESS", "checks": [{"name": "all", "ok": True}], "duration_seconds": 30})
    RestoreDrill.objects.update(recorded_at=timezone.now() - dt.timedelta(days=91))
    c = card(ops().collect_operations(actor_for(env.admin)), "restore_drill")
    assert c["status"] == "WARN" and "91일" in c["message"]
    assert c["metrics"] == {"days_since": 91, "cycle_days": 90, "duration_seconds": 30}
    RestoreDrill.objects.update(recorded_at=timezone.now() - dt.timedelta(days=10))
    assert card(ops().collect_operations(actor_for(env.admin)), "restore_drill")["status"] == "OK"


def test_backup_set_is_success_only_when_every_file_verifies(env):
    res = upload(env.admin, files.docx(["원본"]), "a.docx")
    target = env.tmp / "backup1"
    bset = ops().create_backup(target)
    assert bset.status == "SUCCESS"
    manifest = json.loads((target / "manifest.json").read_text(encoding="utf-8"))
    assert manifest["counts"]["asset_versions"] == 1 and manifest["assets"][0]["asset_version_id"] == res["version_id"]
    assert "DJANGO_SECRET_KEY" in manifest["required_secrets"] and "test-only" not in json.dumps(manifest)
    assert (target / "db.json").exists()
    dash = ops().collect_operations(actor_for(env.admin))
    assert card(dash, "backup")["status"] == "OK"


def test_backup_metrics_hours_since_and_rpo(env):
    from apps.operations.models import BackupSet

    upload(env.admin)
    ops().create_backup(env.tmp / "m")
    m = card(ops().collect_operations(actor_for(env.admin)), "backup")["metrics"]
    assert m["hours_since_valid"] < 1 and m["rpo_hours"] == 24 and m["last_asset_count"] == 1
    assert m["last_duration_seconds"] is not None and m["last_duration_seconds"] >= 0
    BackupSet.objects.update(snapshot_at=timezone.now() - dt.timedelta(hours=30))
    b = card(ops().collect_operations(actor_for(env.admin)), "backup")
    assert b["status"] == "WARN" and b["metrics"]["hours_since_valid"] >= 30


def test_missing_source_makes_backup_incomplete(env, settings):
    from apps.assets import storage
    from apps.assets.models import AssetVersion

    res = upload(env.admin)
    v = AssetVersion.objects.get(id=res["version_id"])
    path = storage.path_of(v.storage_key)
    path.chmod(0o644)
    path.unlink()
    bset = ops().create_backup(env.tmp / "backup2")
    assert bset.status == "INCOMPLETE" and bset.missing_count == 1
    b = card(ops().collect_operations(actor_for(env.admin)), "backup")
    assert b["status"] != "OK" and "INCOMPLETE" in json.dumps(b["detail"])


def test_backup_failure_and_restore_drill_failure_are_distinct(env):
    upload(env.admin)
    ops().create_backup(env.tmp / "ok")
    ops().record_restore_drill("set-x", {"status": "FAILED", "checks": [{"name": "asset_hashes", "ok": False}], "duration_seconds": 12})
    dash = ops().collect_operations(actor_for(env.admin))
    assert card(dash, "backup")["status"] == "OK"
    assert card(dash, "restore_drill")["status"] == "FAILED"
    ops().record_restore_drill("set-y", {"status": "SUCCESS", "checks": [{"name": "all", "ok": True}], "duration_seconds": 30})
    assert card(ops().collect_operations(actor_for(env.admin)), "restore_drill")["status"] == "OK"


def test_old_backup_violates_rpo(env):
    from apps.operations.models import BackupSet

    upload(env.admin)
    ops().create_backup(env.tmp / "old")
    BackupSet.objects.update(snapshot_at=timezone.now() - dt.timedelta(hours=30))
    b = card(ops().collect_operations(actor_for(env.admin)), "backup")
    assert b["status"] == "WARN" and "RPO" in b["message"]


def test_verify_detects_tampered_backup(env):
    upload(env.admin, b"original")
    target = env.tmp / "b"
    ops().create_backup(target)
    assert ops().verify_backup_files(target)["ok"] is True
    obj = next((target / "files").rglob("*"))
    while obj.is_dir():
        obj = next(obj.iterdir())
    obj.chmod(0o644)
    obj.write_bytes(b"tampered")
    result = ops().verify_backup_files(target)
    assert result["ok"] is False and result["mismatched"]


def test_maintenance_mode_blocks_writes(api, env):
    a = api()
    a.login("admin")
    ops().set_maintenance(actor_for(env.admin), True, meta(reason="백업"))
    res = a.post("/api/v1/projects", {"code": "X", "name": "x"}, key="k")
    assert res.status_code == 503 and res.json()["error"]["code"] == "MAINTENANCE"
    assert a.get("/api/v1/projects").status_code == 200
    ops().set_maintenance(actor_for(env.admin), False, meta(reason="백업 끝"))
    assert a.post("/api/v1/projects", {"code": "X", "name": "x"}, key="k2").status_code == 201


def test_failed_job_retry(env):
    from apps.jobs.models import BackgroundJob

    job = BackgroundJob.objects.create(kind="asset.scan", unique_key="f", status="FAILED", attempts=5, last_error_code="X")
    ops().retry_job(actor_for(env.admin), job.id, meta())
    job.refresh_from_db()
    assert job.status == "QUEUED" and job.attempts == 0
    from apps.core.errors import StateConflictError

    with pytest.raises(StateConflictError):
        ops().retry_job(actor_for(env.admin), job.id, meta())


def test_operations_api(api, env):
    a = api()
    a.login("admin")
    dash = a.get("/api/v1/operations/status").json()["data"]
    assert {c["key"] for c in dash["cards"]} >= {"db", "storage", "worker", "capacity", "backup", "restore_drill", "security", "clock"}
    assert "외부 시점인증" in card(dash, "clock")["message"]
    assert card(dash, "db")["metrics"]["samples"] == 5
    assert "metrics" not in card(dash, "security") and "metrics" not in card(dash, "clock")


def test_health_signal_for_every_signed_in_user(api, env, make_user):
    """헤더 연결 신호: 로그인한 누구나 DB 응답과 점검(백업) 여부만 받는다. 운영 상세는 없다."""
    make_user("plain")
    a = api()
    assert a.get("/api/v1/health").status_code in (401, 403)
    a.login("plain")
    assert a.get("/api/v1/health").json()["data"] == {"maintenance": False}
    ops().set_maintenance(actor_for(env.admin), True, meta(reason="백업"))
    res = a.get("/api/v1/health")
    assert res.json()["data"] == {"maintenance": True} and res["Cache-Control"] == "no-store"


# ---- T25: 외장 하드 백업 화면·알림 (A-37) ----

BACKUPS = "/api/v1/operations/backups"


@pytest.fixture
def hdd(env, settings):
    root = env.tmp / "hdd"
    root.mkdir()
    settings.BACKUP_TARGETS = [str(root)]
    return root


def backup_notifications(user):
    from apps.notifications.services import list_notifications

    return [n for n in list_notifications(actor_for(user)) if n["kind"] == "BACKUP_DUE"]


def test_backup_targets_come_from_setting_and_report_free_space(api, env, settings):
    (env.tmp / "hdd").mkdir()
    settings.BACKUP_TARGETS = [str(env.tmp / "hdd"), str(env.tmp / "missing")]
    a = api()
    a.login("admin")
    res = a.get(BACKUPS)
    assert res.status_code == 200 and "no-store" in res["Cache-Control"]
    data = res.json()["data"]
    assert [t["root"] for t in data["targets"]] == [str(env.tmp / "hdd")]
    assert data["targets"][0]["free_bytes"] > 0 and data["targets"][0]["total_bytes"] > 0
    assert data["last_job"] is None and data["sets"] == []


def test_backup_request_rejects_target_outside_list(api, env, hdd):
    from apps.jobs.models import BackgroundJob

    a = api()
    a.login("admin")
    for i, bad in enumerate((str(env.tmp / "other"), "", None, 5)):
        res = a.post(BACKUPS, {"target": bad}, key=f"k{i}")
        assert res.status_code == 422 and res.json()["error"]["code"] == "VALIDATION_FAILED", bad
        assert "target" in res.json()["error"]["fields"]
    assert BackgroundJob.objects.count() == 0


def test_backup_request_enqueues_job_and_worker_completes_it(api, env, hdd):
    from apps.audit.models import AuditEvent
    from apps.jobs.models import BackgroundJob
    from apps.jobs.worker import run_until_idle
    from apps.operations.models import BackupSet, MaintenanceState

    upload(env.admin)
    a = api()
    a.login("admin")
    res = a.post(BACKUPS, {"target": str(hdd)}, key="k1")
    assert res.status_code == 202
    data = res.json()["data"]
    assert data["location"].startswith(str(hdd / "ELN-backup"))
    job = BackgroundJob.objects.get(id=data["job_id"])
    assert job.status == "QUEUED" and job.kind == "backup.create"
    assert a.get(BACKUPS).json()["data"]["last_job"]["status"] == "QUEUED"

    run_until_idle()
    job.refresh_from_db()
    assert job.status == "SUCCEEDED"
    bset = BackupSet.objects.get()
    assert bset.status == "SUCCESS" and bset.location == data["location"]
    assert MaintenanceState.is_active() is False
    event = AuditEvent.objects.get(action="operations.backup_requested")
    assert event.after_ref == data["location"] and str(event.resource_id) == data["job_id"]
    got = a.get(BACKUPS).json()["data"]
    assert got["last_job"]["status"] == "SUCCEEDED" and got["sets"][0]["status"] == "SUCCESS"


def test_second_backup_request_while_queued_is_409(api, env, hdd):
    a = api()
    a.login("admin")
    assert a.post(BACKUPS, {"target": str(hdd)}, key="k1").status_code == 202
    res = a.post(BACKUPS, {"target": str(hdd)}, key="k2")
    assert res.status_code == 409 and res.json()["error"]["code"] == "STATE_CONFLICT"


def test_failed_backup_is_not_retried_and_maintenance_is_off(api, env, hdd):
    from pathlib import Path

    from apps.jobs.models import BackgroundJob
    from apps.jobs.worker import run_until_idle
    from apps.operations.models import MaintenanceState

    a = api()
    a.login("admin")
    location = Path(a.post(BACKUPS, {"target": str(hdd)}, key="k1").json()["data"]["location"])
    location.mkdir(parents=True)
    (location / "stray.txt").write_text("x")  # 비어 있지 않은 위치 -> ValueError
    run_until_idle()
    job = BackgroundJob.objects.get()
    assert job.status == "FAILED" and job.attempts == 1 and job.last_error_code == "ValueError"
    assert MaintenanceState.is_active() is False
    assert a.get(BACKUPS).json()["data"]["last_job"]["status"] == "FAILED"


def test_backup_create_command_uses_shared_runner(env):
    from django.core.management import call_command

    from apps.operations.models import BackupSet, MaintenanceState

    call_command("backup_create", target=str(env.tmp / "cmd"))
    assert BackupSet.objects.get().status == "SUCCESS"
    assert MaintenanceState.is_active() is False


def test_backup_due_notification_once_per_day_to_operations_holders(env, make_user):
    from apps.jobs.worker import run_until_idle

    plain = make_user("plain")
    run_until_idle()
    run_until_idle()
    got = backup_notifications(env.admin)
    assert len(got) == 1 and backup_notifications(plain) == []
    n = got[0]
    assert n["target_type"] == "system" and n["state"] == "INFO" and n["group"] == "system" and n["accessible"] is True
    assert n["subject"] is None and n["note_id"] is None


def test_backup_due_not_sent_when_snapshot_is_fresh(env):
    from apps.jobs.worker import run_until_idle
    from apps.operations.models import BackupSet

    ops().create_backup(env.tmp / "fresh")
    run_until_idle()
    assert backup_notifications(env.admin) == []
    BackupSet.objects.update(snapshot_at=timezone.now() - dt.timedelta(hours=30))
    run_until_idle()
    assert len(backup_notifications(env.admin)) == 1


def test_backups_api_requires_operations_grant(api, env, make_user, hdd):
    make_user("plain")
    a = api()
    a.login("plain")
    assert a.get(BACKUPS).status_code == 403
    res = a.post(BACKUPS, {"target": str(hdd)}, key="k1")
    assert res.status_code == 403 and res.json()["error"]["code"] == "PERMISSION_DENIED"


def test_worker_restart_releases_interrupted_backup(env):
    """백업 중 worker가 죽으면 점검 모드가 켜진 채 남는다. worker가 다시 시작할 때 그 작업을 실패로 닫고 점검을 끈다."""
    from apps.jobs.models import BackgroundJob
    from apps.operations.backup import recover_interrupted_backup
    from apps.operations.models import BackupSet, MaintenanceState

    MaintenanceState.objects.update_or_create(id=1, defaults={"active": True, "reason": "backup"})
    job = BackgroundJob.objects.create(kind="backup.create", unique_key="b", status="RUNNING", attempts=1, max_attempts=1,
                                       lease_until=timezone.now() - dt.timedelta(hours=1))
    bset = BackupSet.objects.create(location=str(env.tmp / "x"))
    recover_interrupted_backup()
    job.refresh_from_db()
    bset.refresh_from_db()
    assert job.status == "FAILED" and job.last_error_code == "WorkerRestarted"
    assert bset.status == "FAILED" and MaintenanceState.is_active() is False


def test_worker_restart_keeps_manual_maintenance(env):
    from apps.operations.backup import recover_interrupted_backup
    from apps.operations.models import MaintenanceState

    MaintenanceState.objects.update_or_create(id=1, defaults={"active": True, "reason": "서버 점검"})
    recover_interrupted_backup()
    assert MaintenanceState.is_active() is True


def test_backup_job_rechecks_target_at_run_time(api, env, hdd, settings):
    """요청 뒤 저장 위치가 목록에서 빠지면(외장 하드 분리·문자 변경) 실행하지 않는다."""
    from apps.jobs.models import BackgroundJob
    from apps.jobs.worker import run_until_idle
    from apps.operations.models import BackupSet

    a = api()
    a.login("admin")
    assert a.post(BACKUPS, {"target": str(hdd)}, key="k1").status_code == 202
    settings.BACKUP_TARGETS = []
    run_until_idle()
    assert BackgroundJob.objects.get().status == "FAILED" and not BackupSet.objects.exists()


def test_backup_target_with_trailing_separator_runs(api, env, settings):
    """설정값 끝에 경로 구분자가 붙어 있어도 목록에 보인 위치는 실행 시 재검사를 통과한다."""
    import os

    from apps.jobs.models import BackgroundJob
    from apps.jobs.worker import run_until_idle

    root = env.tmp / "hdd2"
    root.mkdir()
    settings.BACKUP_TARGETS = [str(root) + os.sep]
    a = api()
    a.login("admin")
    assert a.post(BACKUPS, {"target": str(root) + os.sep}, key="k1").status_code == 202
    run_until_idle()
    assert BackgroundJob.objects.get().status == "SUCCEEDED"


@pytest.mark.django_db(transaction=True)
def test_restore_replaces_seeded_roles_with_backup_roles(env):
    """새 환경의 이관이 만든 시작 역할 대신 백업의 (편집된) 역할이 남아야 한다. 겹치는 권한 줄도 없어야 한다."""
    from django.core.management import call_command

    from apps.authorization.models import Role, RoleAssignment, RoleGrant
    from apps.authorization.roles import replace_role
    from apps.authorization.seed import SEED_ROLES, seed_roles
    from apps.operations.backup import restore_backup

    edited = [{"action": a, "ownership": o} for a, o in SEED_ROLES["AUTHOR"]["grants"] if a != "notes.amend"]
    edited.append({"action": "exports.create", "ownership": "ANY"})
    replace_role(actor_for(env.admin), "AUTHOR", edited, 1, meta())
    ops().create_backup(env.tmp / "b")
    call_command("flush", verbosity=0, interactive=False)
    seed_roles(Role, RoleGrant)  # 새 환경의 0004 이관이 만든 시작 역할
    restore_backup(env.tmp / "b")
    got = list(RoleGrant.objects.filter(role_id="AUTHOR").values_list("action", "ownership"))
    assert sorted(got) == sorted((x["action"], x["ownership"]) for x in edited)
    assert Role.objects.get(name="AUTHOR").version == 2
    # 명시 PK로 복원한 뒤 자동 증가 시퀀스가 맞아야 새 행(역할 지정·요청키 기록)이 들어간다(PostgreSQL 회귀).
    from apps.accounts.models import User
    from apps.accounts.services import create_user

    admin = User.objects.get(login_name="admin")
    assert RoleAssignment.objects.filter(user=admin, role_id="MANAGER", scope_id=None).exists()
    create_user(actor_for(admin), "after-restore", "복원 뒤", meta())
    replace_role(actor_for(admin), "AUTHOR", edited, 2, meta())
