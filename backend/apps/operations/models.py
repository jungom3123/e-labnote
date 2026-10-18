import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class MaintenanceState(models.Model):
    """점검 모드(단일 행). 켜져 있으면 변경 요청과 작업 처리를 멈춘다(백업 일관성)."""

    id = models.PositiveSmallIntegerField(primary_key=True, default=1)
    active = models.BooleanField(default=False)
    reason = models.TextField(blank=True)
    changed_at = models.DateTimeField(null=True)
    changed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")

    @classmethod
    def is_active(cls) -> bool:
        return cls.objects.filter(id=1, active=True).exists()


class WorkerHeartbeat(models.Model):
    id = models.PositiveSmallIntegerField(primary_key=True, default=1)
    last_seen = models.DateTimeField()

    @classmethod
    def beat(cls):
        cls.objects.update_or_create(id=1, defaults={"last_seen": timezone.now()})


class BackupSet(models.Model):
    """복구 가능한 하나의 세트. 모든 파일이 검증된 경우에만 SUCCESS."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True)
    snapshot_at = models.DateTimeField(null=True)  # RPO 판단 기준(마지막 유효 스냅샷 기준시각)
    status = models.CharField(max_length=12, default="RUNNING")  # RUNNING/SUCCESS/INCOMPLETE/FAILED
    location = models.CharField(max_length=500)
    manifest_hash = models.CharField(max_length=64, blank=True)
    asset_count = models.IntegerField(default=0)
    missing_count = models.IntegerField(default=0)
    error_code = models.CharField(max_length=100, blank=True)


class RestoreDrill(models.Model):
    """격리 환경 복구 시험 결과. 모든 필수 점검 통과 시에만 SUCCESS."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    backup_set_ref = models.CharField(max_length=100)
    recorded_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=10)
    duration_seconds = models.IntegerField(null=True)
    evidence = models.JSONField(default=dict)
