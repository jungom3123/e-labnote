"""운영 상태 수집·백업·복구 시험 기록 (FR-018, FR-019). 미점검을 정상으로 표시하지 않는다."""
import datetime as dt
import shutil
from pathlib import Path
from uuid import UUID

from django.conf import settings
from django.db import connection
from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import NotFoundError, StateConflictError
from apps.operations.backup import create_backup, verify_backup_files  # noqa: F401 — 서비스 진입점으로 다시 내보낸다
from apps.operations.models import BackupSet, MaintenanceState, RestoreDrill, WorkerHeartbeat

PROPOSED_RPO = dt.timedelta(hours=24)  # 운영 문서 5장 제안값(확정 아님)
HEARTBEAT_STALE = dt.timedelta(minutes=2)
QUEUE_STALE = dt.timedelta(minutes=10)
LOW_FREE_RATIO = 0.15
ORDER = {"FAILED": 3, "WARN": 2, "UNCHECKED": 1, "OK": 0}


def _card(key, title, status, message, detail=None):
    return {"key": key, "title": title, "status": status, "message": message, "detail": detail or {},
            "checked_at": timezone.now().isoformat()}


def _db_card():
    try:
        with connection.cursor() as c:
            c.execute("SELECT 1")
        return _card("db", "DB", "OK", f"{connection.vendor} 연결 정상")
    except Exception as e:  # noqa: BLE001
        return _card("db", "DB", "FAILED", "DB 연결 실패", {"error": type(e).__name__})


def _storage_card():
    root = Path(settings.ASSET_ROOT)
    try:
        root.mkdir(parents=True, exist_ok=True)
        probe = root / ".health-probe"
        probe.write_bytes(b"ok")
        probe.unlink()
        return _card("storage", "원본 저장소", "OK", "쓰기·삭제 점검 통과")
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
    if now - hb.last_seen > HEARTBEAT_STALE:
        return _card("worker", "작업 처리", "WARN", "작업 처리기 응답이 없습니다(대기 작업이 없어도 정상으로 보지 않음).", detail)
    if oldest and now - oldest > QUEUE_STALE:
        return _card("worker", "작업 처리", "WARN", "오래 기다리는 작업이 있습니다.", detail)
    if detail["failed"]:
        return _card("worker", "작업 처리", "WARN", f"실패한 작업 {detail['failed']}건", detail)
    return _card("worker", "작업 처리", "OK", "작업 처리기 정상", detail)


def _usage(path) -> dict:
    p = Path(path)
    while not p.exists():
        p = p.parent
    total, used, free = shutil.disk_usage(p)
    return {"path": str(path), "free_bytes": free, "total_bytes": total, "free_ratio": round(free / total, 3)}


def _capacity_card():
    stores = {"assets": _usage(settings.ASSET_ROOT)}
    if connection.vendor == "sqlite":
        stores["db"] = _usage(Path(connection.settings_dict["NAME"]).parent if connection.settings_dict["NAME"] != ":memory:" else settings.BASE_DIR)
    backup_root = getattr(settings, "BACKUP_ROOT", None)
    if backup_root:
        stores["backup"] = _usage(backup_root)
    low = [k for k, v in stores.items() if v["free_ratio"] < LOW_FREE_RATIO]
    # 저장소별로 따로 판단한다(하나로 합쳐 부족을 숨기지 않는다)
    if low:
        return _card("capacity", "용량", "WARN", f"여유 공간 부족: {', '.join(low)}", stores)
    return _card("capacity", "용량", "OK", "저장소별 여유 공간 15% 이상", stores)


def _backup_card():
    latest = BackupSet.objects.order_by("-started_at").first()
    if latest is None:
        return _card("backup", "백업", "UNCHECKED", "유효한 백업 세트가 없습니다.")
    valid = BackupSet.objects.filter(status="SUCCESS").order_by("-snapshot_at").first()
    detail = {"latest_attempt": {"id": str(latest.id), "status": latest.status, "started_at": latest.started_at.isoformat(),
                                 "missing": latest.missing_count},
              "last_valid_snapshot_at": valid.snapshot_at.isoformat() if valid else None}
    if valid is None:
        return _card("backup", "백업", "WARN", "성공한(완전한) 백업 세트가 없습니다.", detail)
    if latest.status != "SUCCESS":
        return _card("backup", "백업", "WARN", f"최근 백업 시도가 {latest.status}입니다.", detail)
    if timezone.now() - valid.snapshot_at > PROPOSED_RPO:
        return _card("backup", "백업", "WARN", "마지막 유효 스냅샷이 RPO 24시간(제안 기준)을 넘었습니다.", detail)
    return _card("backup", "백업", "OK", "최근 유효 백업 세트 있음", detail)


def _drill_card():
    latest = RestoreDrill.objects.order_by("-recorded_at").first()
    if latest is None:
        return _card("restore_drill", "복구 시험", "UNCHECKED", "복구 시험을 한 적이 없습니다.")
    detail = {"id": str(latest.id), "backup_set": latest.backup_set_ref, "recorded_at": latest.recorded_at.isoformat(),
              "duration_seconds": latest.duration_seconds,
              "failed_checks": [c["name"] for c in latest.evidence.get("checks", []) if not c.get("ok")]}
    if latest.status != "SUCCESS":
        return _card("restore_drill", "복구 시험", "FAILED", "최근 복구 시험이 실패했습니다.", detail)
    return _card("restore_drill", "복구 시험", "OK", "최근 복구 시험 통과", detail)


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
    transport = getattr(settings, "TRANSPORT", "unknown")
    detail["transport"] = {"https": "HTTPS", "http-local": "HTTP(이 PC 안에서만 접속)", "http-dev": "HTTP(개발)",
                           "http-lan-insecure": "HTTP(LAN 공개·암호화 없음)"}.get(transport, transport)
    if transport == "http-lan-insecure":
        return _card("security", "보안·운영", "WARN", "암호화 없이 LAN에 열려 있습니다. 인증서(tls/)를 설치하세요.", detail)
    status = "WARN" if not settings.ASSET_SCAN_COMMAND else "OK"
    message = "외부 악성코드 검사기가 연결되지 않았습니다." if status == "WARN" else "건수만 표시합니다(프로젝트명·본문 미노출)."
    return _card("security", "보안·운영", status, message, detail)


def _clock_card():
    from apps.operations import clock

    server = getattr(settings, "TIME_SERVER", "")
    detail = {"server_time_utc": timezone.now().isoformat(), "time_server": server or None}
    note = "서버 시각은 외부 시점인증이 아닙니다."
    if not server:
        return _card("clock", "서버 시간", "UNCHECKED", f"시간 서버가 설정되지 않아 점검하지 않았습니다. {note}", detail)
    r = clock.check(server)
    detail.update(r)
    if r["status"] == "OK":
        return _card("clock", "서버 시간", "OK", f"시간 서버와 차이 {r['offset_seconds']:+.1f}초. {note}", detail)
    if r["offset_seconds"] is not None:
        return _card("clock", "서버 시간", "WARN",
                     f"시간 서버와 {r['offset_seconds']:+.1f}초 차이납니다. Windows 시간 동기화를 확인하세요. {note}", detail)
    return _card("clock", "서버 시간", r["status"], f"{r['error']} {note}", detail)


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
