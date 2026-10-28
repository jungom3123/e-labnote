"""작업 worker. 처리기는 같은 입력을 다시 받아도 결과를 중복 생성하지 않아야 한다(멱등)."""
import datetime as dt
import logging

from django.db import connection, transaction
from django.db.models import Q
from django.utils import timezone

from apps.jobs.models import BackgroundJob

log = logging.getLogger(__name__)
LEASE = dt.timedelta(minutes=5)


def _scan(payload):
    from apps.assets.processing import scan_version

    scan_version(payload["version_id"])


def _extract(payload):
    from apps.assets.processing import extract_version

    extract_version(payload["version_id"])


def _export(payload):
    from apps.exports.packager import build_export

    build_export(payload["export_id"])


def _backup(payload):
    from apps.operations.backup import run_backup_with_maintenance
    from apps.operations.services import backup_targets

    # 요청 뒤 외장 하드가 빠지거나 드라이브 문자가 바뀌었으면 쓰지 않는다
    if payload.get("target") not in {t["root"] for t in backup_targets()}:
        raise ValueError("backup target no longer offered")
    run_backup_with_maintenance(payload["location"])


HANDLERS = {"asset.scan": _scan, "asset.extract": _extract, "export.build": _export, "backup.create": _backup}


def claim_next(now=None):
    now = now or timezone.now()
    due = Q(status__in=["QUEUED", "RETRY_WAIT"], run_after__lte=now) | Q(status="RUNNING", lease_until__lt=now)
    with transaction.atomic():
        qs = BackgroundJob.objects.filter(due).order_by("created_at")
        if connection.features.has_select_for_update_skip_locked:
            qs = qs.select_for_update(skip_locked=True)
        job = qs.first()
        if job is None:
            return None
        if job.status == "RUNNING" and job.attempts >= job.max_attempts:
            # 매번 worker가 죽는 작업은 무한히 다시 가져가지 않는다
            job.status, job.last_error_code, job.lease_until = "FAILED", "LeaseExpired", None
            job.save(update_fields=["status", "last_error_code", "lease_until", "updated_at"])
            return claim_next(now)
        job.status = "RUNNING"
        job.attempts += 1
        job.lease_until = now + LEASE
        job.save(update_fields=["status", "attempts", "lease_until", "updated_at"])
        return job


def run_one(now=None) -> bool:
    now = now or timezone.now()
    job = claim_next(now)
    if job is None:
        return False
    try:
        handler = HANDLERS[job.kind]
        handler(job.payload)
    except Exception as e:  # noqa: BLE001 — 작업 실패는 상태로 남기고 worker는 계속 돈다
        job.last_error_code = type(e).__name__[:100]
        if job.attempts >= job.max_attempts:
            job.status = "FAILED"
        else:
            job.status = "RETRY_WAIT"
            job.run_after = now + dt.timedelta(seconds=30 * 2 ** job.attempts)
        log.warning("job %s %s failed: %s", job.kind, job.id, job.last_error_code)
    else:
        job.status = "SUCCEEDED"
        job.last_error_code = ""
    job.lease_until = None
    job.save(update_fields=["status", "last_error_code", "run_after", "lease_until", "updated_at"])
    return True


def run_until_idle(now=None, limit: int = 1000) -> int:
    from apps.operations.models import MaintenanceState, WorkerHeartbeat
    from apps.operations.services import notify_backup_due

    WorkerHeartbeat.beat()
    notify_backup_due()  # 점검 중에도 호출한다: 날짜별 중복 제거라 비용이 거의 없다
    if MaintenanceState.is_active():
        return 0  # 점검(백업) 중에는 새 작업을 처리하지 않는다
    done = 0
    while done < limit and run_one(now):
        done += 1
    return done
