"""운영 상태 수집·백업·복구 시험 기록 (FR-018, FR-019). 미점검을 정상으로 표시하지 않는다."""
import datetime as dt
import os
import shutil
import statistics
import string
import time
from pathlib import Path
from uuid import UUID

from django.conf import settings
from django.db import connection
from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import NotFoundError, StateConflictError, ValidationFailedError
from apps.operations.backup import create_backup, verify_backup_files  # noqa: F401 — 서비스 진입점으로 다시 내보낸다
from apps.operations.models import BackupSet, MaintenanceState, RestoreDrill, WorkerHeartbeat

RPO = dt.timedelta(hours=24)  # A-37 확정
HEARTBEAT_STALE = dt.timedelta(minutes=2)
QUEUE_STALE = dt.timedelta(minutes=10)
LOW_FREE_RATIO = 0.15
DB_SLOW_MS = 200  # 제안 목표(측정 전 임시값)
DRILL_CYCLE_DAYS = 90  # A-37: 분기 1회
ORDER = {"FAILED": 3, "WARN": 2, "UNCHECKED": 1, "OK": 0}


def _card(key, title, status, message, detail=None, metrics=None):
    card = {"key": key, "title": title, "status": status, "message": message, "detail": detail or {},
            "checked_at": timezone.now().isoformat()}
    if metrics is not None:
        card["metrics"] = metrics
    return card


def _db_card():
    try:
        samples = []
        with connection.cursor() as c:
            for _ in range(5):
                t0 = time.perf_counter()
                c.execute("SELECT 1")
                samples.append((time.perf_counter() - t0) * 1000)
        query_ms = round(statistics.median(samples), 1)
        metrics = {"query_ms": query_ms, "samples": len(samples)}
        if query_ms > DB_SLOW_MS:
            return _card("db", "DB", "WARN", f"DB 응답이 느립니다({query_ms} ms)", metrics=metrics)
        return _card("db", "DB", "OK", f"{connection.vendor} 연결 정상", metrics=metrics)
    except Exception as e:  # noqa: BLE001
        return _card("db", "DB", "FAILED", "DB 연결 실패", {"error": type(e).__name__})


def _storage_card():
    root = Path(settings.ASSET_ROOT)
    try:
        root.mkdir(parents=True, exist_ok=True)
        probe = root / ".health-probe"
        t0 = time.perf_counter()
        probe.write_bytes(b"ok")
        t1 = time.perf_counter()
        content = probe.read_bytes()
        t2 = time.perf_counter()
        probe.unlink()
        if content != b"ok":
            return _card("storage", "원본 저장소", "FAILED", "원본 저장소 읽기 내용 불일치", {"error": "ProbeMismatch"})
        return _card("storage", "원본 저장소", "OK", "쓰기·읽기·삭제 점검 통과",
                     metrics={"write_ms": round((t1 - t0) * 1000, 1), "read_ms": round((t2 - t1) * 1000, 1)})
    except OSError as e:
        return _card("storage", "원본 저장소", "FAILED", "원본 저장소 접근 실패", {"error": type(e).__name__})


def _worker_card():
    from django.db.models import Count, Min

    from apps.jobs.models import BackgroundJob

    counts = dict(BackgroundJob.objects.values_list("status").annotate(n=Count("id")))
    oldest = BackgroundJob.objects.filter(status__in=["QUEUED", "RETRY_WAIT"]).aggregate(t=Min("created_at"))["t"]
    detail = {"queued": counts.get("QUEUED", 0), "running": counts.get("RUNNING", 0), "retry_wait": counts.get("RETRY_WAIT", 0),
              "failed": counts.get("FAILED", 0), "oldest_waiting": oldest.isoformat() if oldest else None}
    hb = WorkerHeartbeat.objects.filter(id=1).first()
    if hb is None:
        return _card("worker", "작업 처리", "UNCHECKED", "작업 처리기 실행 기록이 없습니다.", detail)
    detail["last_seen"] = hb.last_seen.isoformat()
    now = timezone.now()
    metrics = {k: detail[k] for k in ("queued", "running", "retry_wait", "failed")}
    metrics["oldest_waiting_seconds"] = int((now - oldest).total_seconds()) if oldest else None
    metrics["heartbeat_age_seconds"] = int((now - hb.last_seen).total_seconds())
    if now - hb.last_seen > HEARTBEAT_STALE:
        return _card("worker", "작업 처리", "WARN", "작업 처리기 응답이 없습니다(대기 작업이 없어도 정상으로 보지 않음).", detail, metrics)
    if oldest and now - oldest > QUEUE_STALE:
        return _card("worker", "작업 처리", "WARN", "오래 기다리는 작업이 있습니다.", detail, metrics)
    if detail["failed"]:
        return _card("worker", "작업 처리", "WARN", f"실패한 작업 {detail['failed']}건", detail, metrics)
    return _card("worker", "작업 처리", "OK", "작업 처리기 정상", detail, metrics)


def _usage(path) -> dict:
    p = Path(path)
    while not p.exists():
        p = p.parent
    total, used, free = shutil.disk_usage(p)
    return {"path": str(path), "free_bytes": free, "total_bytes": total, "free_ratio": round(free / total, 3)}


def _capacity_card():
    from django.db.models import Sum

    from apps.assets.models import AssetVersion
    from apps.notes.models import Note

    stores = {"assets": _usage(settings.ASSET_ROOT)}
    if connection.vendor == "sqlite":
        stores["db"] = _usage(Path(connection.settings_dict["NAME"]).parent if connection.settings_dict["NAME"] != ":memory:" else settings.BASE_DIR)
    backup_root = getattr(settings, "BACKUP_ROOT", None)
    if backup_root:
        stores["backup"] = _usage(backup_root)
    volumes = [{"name": k, "path": v["path"], "used_bytes": v["total_bytes"] - v["free_bytes"], "total_bytes": v["total_bytes"],
                "used_ratio": round((v["total_bytes"] - v["free_bytes"]) / v["total_bytes"], 3)} for k, v in stores.items()]
    volume = {"notes": Note.objects.count(), "asset_versions": AssetVersion.objects.count(),
              "asset_bytes": AssetVersion.objects.aggregate(s=Sum("byte_size"))["s"] or 0}
    metrics = {"volumes": volumes, "volume": volume}
    low = [k for k, v in stores.items() if v["free_ratio"] < LOW_FREE_RATIO]
    # 저장소별로 따로 판단한다(하나로 합쳐 부족을 숨기지 않는다)
    if low:
        return _card("capacity", "용량", "WARN", f"여유 공간 부족: {', '.join(low)}", stores, metrics)
    return _card("capacity", "용량", "OK", "저장소별 여유 공간 15% 이상", stores, metrics)


def _backup_card():
    latest = BackupSet.objects.order_by("-started_at").first()
    if latest is None:
        return _card("backup", "백업", "UNCHECKED", "유효한 백업 세트가 없습니다.")
    valid = BackupSet.objects.filter(status="SUCCESS").order_by("-snapshot_at").first()
    detail = {"latest_attempt": {"id": str(latest.id), "status": latest.status, "started_at": latest.started_at.isoformat(),
                                 "missing": latest.missing_count},
              "last_valid_snapshot_at": valid.snapshot_at.isoformat() if valid else None}
    now = timezone.now()
    metrics = {"hours_since_valid": round((now - valid.snapshot_at).total_seconds() / 3600, 1) if valid else None,
               "rpo_hours": int(RPO.total_seconds() // 3600),
               "last_duration_seconds": int((latest.finished_at - latest.started_at).total_seconds()) if latest.finished_at else None,
               "last_asset_count": latest.asset_count}
    if valid is None:
        return _card("backup", "백업", "WARN", "성공한(완전한) 백업 세트가 없습니다.", detail, metrics)
    if latest.status != "SUCCESS":
        return _card("backup", "백업", "WARN", f"최근 백업 시도가 {latest.status}입니다.", detail, metrics)
    if now - valid.snapshot_at > RPO:
        return _card("backup", "백업", "WARN", "마지막 유효 스냅샷이 RPO 24시간을 넘었습니다.", detail, metrics)
    return _card("backup", "백업", "OK", "최근 유효 백업 세트 있음", detail, metrics)


def _drill_card():
    latest = RestoreDrill.objects.order_by("-recorded_at").first()
    if latest is None:
        return _card("restore_drill", "복구 시험", "UNCHECKED", "복구 시험을 한 적이 없습니다.")
    detail = {"id": str(latest.id), "backup_set": latest.backup_set_ref, "recorded_at": latest.recorded_at.isoformat(),
              "duration_seconds": latest.duration_seconds,
              "failed_checks": [c["name"] for c in latest.evidence.get("checks", []) if not c.get("ok")]}
    days = (timezone.now() - latest.recorded_at).days
    metrics = {"days_since": days, "cycle_days": DRILL_CYCLE_DAYS, "duration_seconds": latest.duration_seconds}
    if latest.status != "SUCCESS":
        return _card("restore_drill", "복구 시험", "FAILED", "최근 복구 시험이 실패했습니다.", detail, metrics)
    if days > DRILL_CYCLE_DAYS:
        return _card("restore_drill", "복구 시험", "WARN", f"복구 시험 후 {days}일 지남(분기 1회 기준)", detail, metrics)
    return _card("restore_drill", "복구 시험", "OK", "최근 복구 시험 통과", detail, metrics)


def _security_card():
    from apps.assets.models import AssetScan
    from apps.audit.models import AuditEvent

    since = timezone.now() - dt.timedelta(days=7)
    detail = {
        "quarantined_files": AssetScan.objects.filter(state="QUARANTINED").count(),
        "scan_failed_files": AssetScan.objects.filter(state="FAILED").count(),
        "permission_changes_7d": AuditEvent.objects.filter(action="permission.changed", at__gte=since).count(),
        "scan_engine": "external" if settings.ASSET_SCAN_COMMAND else "structural-v1(외부 악성코드 검사기 미연결)",
    }
    status = "WARN" if not settings.ASSET_SCAN_COMMAND else "OK"
    return _card("security", "보안·운영", status, "건수만 표시합니다(프로젝트명·본문 미노출).", detail)


def _clock_card():
    return _card("clock", "서버 시간", "UNCHECKED",
                 "시간 동기화 확인 수단이 설정되지 않았습니다. 서버 시각은 외부 시점인증이 아닙니다.",
                 {"server_time_utc": timezone.now().isoformat()})


def collect_operations(actor: ActorContext) -> dict:
    authorize(actor, "operations.view", SYSTEM)
    cards = [_db_card(), _storage_card(), _worker_card(), _capacity_card(), _backup_card(), _drill_card(), _security_card(), _clock_card()]
    overall = max(cards, key=lambda c: ORDER[c["status"]])["status"]
    return {"overall": overall, "cards": cards, "maintenance": MaintenanceState.is_active(),
            "app_version": getattr(settings, "APP_VERSION", "dev")}


def record_restore_drill(backup_set_id: str, evidence: dict) -> UUID:
    status = "SUCCESS" if evidence.get("status") == "SUCCESS" and all(c.get("ok") for c in evidence.get("checks", [])) else "FAILED"
    drill = RestoreDrill.objects.create(backup_set_ref=str(backup_set_id), status=status,
                                        duration_seconds=evidence.get("duration_seconds"), evidence=evidence)
    from apps.audit.models import AuditEvent

    AuditEvent.objects.create(action="restore.drill_completed", resource_type="restore_drill", resource_id=drill.id,
                              request_id="restore-drill", after_ref=status)
    return drill.id


def set_maintenance(actor: ActorContext, active: bool, meta: CommandMeta) -> None:
    authorize(actor, "operations.view", SYSTEM)
    MaintenanceState.objects.update_or_create(id=1, defaults={
        "active": active, "reason": meta.reason or "", "changed_at": timezone.now(), "changed_by_id": actor.user_id})
    append_event(actor, "operations.maintenance_on" if active else "operations.maintenance_off", ResourceRef("system", UUID(int=0)), meta)


def list_jobs(actor: ActorContext) -> list:
    from apps.jobs.models import BackgroundJob

    authorize(actor, "operations.view", SYSTEM)
    return [{"id": str(j.id), "kind": j.kind, "status": j.status, "attempts": j.attempts, "max_attempts": j.max_attempts,
             "error_code": j.last_error_code, "created_at": j.created_at.isoformat(), "updated_at": j.updated_at.isoformat()}
            for j in BackgroundJob.objects.exclude(status="SUCCEEDED").order_by("-updated_at")[:200]]


def retry_job(actor: ActorContext, job_id, meta: CommandMeta) -> None:
    """실패한 작업만 다시 대기열에 넣는다. 처리기는 멱등이라 결과가 중복되지 않는다."""
    from apps.jobs.models import BackgroundJob

    authorize(actor, "operations.view", SYSTEM)
    if not BackgroundJob.objects.filter(id=job_id).exists():
        raise NotFoundError()
    if BackgroundJob.objects.filter(id=job_id, status="FAILED").update(status="QUEUED", attempts=0, run_after=timezone.now(),
                                                                       lease_until=None) != 1:
        raise StateConflictError("실패한 작업만 다시 시도할 수 있습니다.")
    append_event(actor, "operations.job_retried", ResourceRef("job", job_id), meta)


# ---- 외장 하드 백업 (A-37) ----

def _excluded_drives() -> set:
    """운영 DB·원본이 있는 드라이브는 백업 위치가 될 수 없다(같은 디스크 사본은 사본이 아님, A-34)."""
    paths = [settings.ASSET_ROOT, settings.BASE_DIR]
    if connection.vendor == "sqlite" and connection.settings_dict["NAME"] != ":memory:":
        paths.append(connection.settings_dict["NAME"])
    return {Path(p).resolve().drive.lower() for p in paths} - {""}


def backup_targets() -> list:
    """서버가 제시하는 저장 위치. 요청의 target은 이 목록의 root와 정확히 같아야 한다."""
    if settings.BACKUP_TARGETS:
        roots = list(settings.BACKUP_TARGETS)
    elif os.name == "nt":
        drives = getattr(os, "listdrives", None)  # 3.12+ 전용
        roots = drives() if drives else [f"{c}:\\" for c in string.ascii_uppercase if os.path.exists(f"{c}:\\")]
        excluded = _excluded_drives()
        roots = [r for r in roots if Path(r).drive.lower() not in excluded]
    else:
        roots = []
    out = []
    for root in roots:
        try:
            total, _, free = shutil.disk_usage(root)  # 없는 경로·준비 안 된 드라이브는 OSError
        except OSError:
            continue
        out.append({"root": root, "free_bytes": free, "total_bytes": total})
    return out


def _backup_jobs():
    from apps.jobs.models import BackgroundJob

    return BackgroundJob.objects.filter(kind="backup.create")


def list_backups(actor: ActorContext) -> dict:
    authorize(actor, "operations.view", SYSTEM)
    job = _backup_jobs().order_by("-created_at").first()
    return {
        "targets": backup_targets(),
        "last_job": {"id": str(job.id), "status": job.status, "location": job.payload.get("location", ""),
                     "error_code": job.last_error_code, "created_at": job.created_at.isoformat(),
                     "updated_at": job.updated_at.isoformat()} if job else None,
        "sets": [{"id": str(b.id), "status": b.status, "location": b.location, "started_at": b.started_at.isoformat(),
                  "finished_at": b.finished_at.isoformat() if b.finished_at else None,
                  "snapshot_at": b.snapshot_at.isoformat() if b.snapshot_at else None,
                  "asset_count": b.asset_count, "missing_count": b.missing_count, "error_code": b.error_code}
                 for b in BackupSet.objects.order_by("-started_at")[:20]],
    }


def request_backup(actor: ActorContext, target, meta: CommandMeta) -> dict:
    """백업을 작업 큐에 넣기만 한다. 실제 실행은 worker가 한다."""
    from apps.jobs.services import enqueue

    authorize(actor, "operations.view", SYSTEM)
    if not isinstance(target, str) or target not in {t["root"] for t in backup_targets()}:  # 신뢰 경계: 임의 경로 금지
        raise ValidationFailedError(fields={"target": "서버가 제시한 저장 위치 중에서 고르세요."})
    if _backup_jobs().filter(status__in=["QUEUED", "RUNNING"]).exists():
        raise StateConflictError("이미 백업이 진행 중입니다.")
    location = Path(target) / "ELN-backup" / timezone.now().strftime("%Y%m%dT%H%M%SZ")
    # shortcut: 두 Manager가 동시에 누르면 위 검사를 둘 다 통과해 작업 2건이 생길 수 있다(단일 worker라 순차 실행, 손상 없음).
    job = enqueue("backup.create", {"location": str(location), "target": target, "requested_by": str(actor.user_id)},
                  unique_key=f"backup.create:{location}", max_attempts=1)
    append_event(actor, "operations.backup_requested", ResourceRef("job", job.job_id), meta, after_ref=str(location))
    return {"job_id": str(job.job_id), "location": str(location)}


def notify_backup_due(now=None) -> None:
    """마지막 유효 스냅샷이 RPO를 넘었으면(없으면) 운영 권한자에게 하루 1회(서울 날짜) 알린다. worker 루프에서 호출."""
    from apps.authorization.services import system_grant_holders
    from apps.notifications.services import local_day, notify

    now = now or timezone.now()
    last = BackupSet.objects.filter(status="SUCCESS").order_by("-snapshot_at").values_list("snapshot_at", flat=True).first()
    if last and now - last <= RPO:
        return
    for uid in system_grant_holders("operations.view"):
        notify(uid, "BACKUP_DUE", UUID(int=0), target_type="system", dedup_key=f"BACKUP_DUE:{local_day(now)}:{uid}")
