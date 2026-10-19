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


def test_old_backup_violates_proposed_rpo(env):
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


def _fake_ntp(offset_seconds, leap=0):
    """127.0.0.1의 임시 SNTP 서버: 현재 시각 + offset을 한 번 응답한다."""
    import socket
    import struct
    import threading
    import time

    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.bind(("127.0.0.1", 0))

    def serve():
        _, addr = sock.recvfrom(48)
        t = time.time() + offset_seconds + 2208988800
        reply = bytes([(leap << 6) | (4 << 3) | 4]) + bytes(39) + struct.pack("!II", int(t), int((t % 1) * 2**32))
        sock.sendto(reply, addr)
        sock.close()

    threading.Thread(target=serve, daemon=True).start()
    return f"127.0.0.1:{sock.getsockname()[1]}"


@pytest.mark.parametrize("offset, leap, expected", [(0.3, 0, "OK"), (90, 0, "WARN"), (0, 3, "WARN")])
def test_clock_card_measures_offset_against_time_server(env, settings, offset, leap, expected):
    settings.TIME_SERVER = _fake_ntp(offset, leap)
    c = card(ops().collect_operations(actor_for(env.admin)), "clock")
    assert c["status"] == expected and "외부 시점인증" in c["message"]
    assert c["detail"]["time_server"] == settings.TIME_SERVER


def test_clock_card_is_unchecked_when_server_unreachable_or_unset(env, settings):
    import socket

    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:  # 응답하지 않는 포트
        s.bind(("127.0.0.1", 0))
        settings.TIME_SERVER = f"127.0.0.1:{s.getsockname()[1]}"
        assert card(ops().collect_operations(actor_for(env.admin)), "clock")["status"] == "UNCHECKED"
    settings.TIME_SERVER = ""
    assert card(ops().collect_operations(actor_for(env.admin)), "clock")["status"] == "UNCHECKED"


def test_original_removed_by_os_antivirus_is_quarantined_and_does_not_break_backups(env):
    """서버 PC 실시간 백신이 업로드 직후 감염 원본을 지운 경우(실측: Defender + EICAR)."""
    from apps.assets import services as assets
    from apps.assets import storage
    from apps.assets.contracts import UploadInput
    from apps.assets.models import AssetScan, AssetVersion
    from apps.catalog.services import create_collection
    from apps.core.errors import DomainError
    from apps.jobs.worker import run_until_idle

    a = actor_for(env.admin)
    coll = create_collection(a, {"scope": "PERSONAL", "name": "원본"}, meta())
    uid = assets.begin_upload(a, UploadInput(coll, "x.txt", 5), meta())
    assets.write_upload_content(a, uid, io.BytesIO(b"virus"))
    assets.complete_upload(a, uid, meta())
    v = AssetVersion.objects.get(id=assets.upload_result(a, uid)["version_id"])
    path = storage.path_of(v.storage_key)
    path.chmod(0o644)
    path.unlink()  # 백신이 지움
    run_until_idle()
    scan = AssetScan.objects.get(asset_version=v)
    assert (scan.state, scan.error_code) == ("QUARANTINED", "REMOVED_BY_ANTIVIRUS")
    with pytest.raises(DomainError):
        assets.fetch_asset(a, v.id, "download")

    upload(env.admin, b"fine", "ok.txt")  # 정상 원본은 그대로 백업된다
    target = env.tmp / "after-av"
    bset = ops().create_backup(target)
    assert bset.status == "SUCCESS" and bset.missing_count == 0
    manifest = json.loads((target / "manifest.json").read_text(encoding="utf-8"))
    assert [r["asset_version_id"] for r in manifest["removed_by_antivirus"]] == [str(v.id)]


@pytest.mark.parametrize("error, expected", [
    (OSError(22, "Invalid argument"), "QUARANTINED"),  # Windows Defender 실측
    (PermissionError(13, "Permission denied"), "PENDING"),  # 일시 오류는 재시도
])
def test_scan_distinguishes_antivirus_block_from_transient_errors(env, monkeypatch, error, expected):
    from apps.assets import processing
    from apps.assets.models import AssetScan

    def blocked(key):
        raise error

    monkeypatch.setattr(processing.storage, "read_bytes", blocked)
    res = upload(env.admin, b"x", "b.txt")
    assert AssetScan.objects.get(asset_version_id=res["version_id"]).state == expected


def test_unreadable_original_does_not_fail_whole_backup(env, monkeypatch):
    import shutil

    from apps.assets import storage
    from apps.assets.models import AssetVersion

    res = upload(env.admin, b"fine", "ok.txt")
    locked = storage.path_of(AssetVersion.objects.get(id=res["version_id"]).storage_key)
    real = shutil.copyfile

    def copy(src, dst):
        if src == locked:
            raise PermissionError(13, "locked")
        return real(src, dst)

    monkeypatch.setattr(shutil, "copyfile", copy)
    bset = ops().create_backup(env.tmp / "locked")
    assert bset.status == "INCOMPLETE" and bset.missing_count == 1
