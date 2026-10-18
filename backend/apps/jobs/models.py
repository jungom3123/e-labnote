import uuid

from django.db import models
from django.utils import timezone


class BackgroundJob(models.Model):
    """DB 작업 큐. QUEUED → RUNNING → SUCCEEDED / RETRY_WAIT / FAILED. 임대 만료 시 다시 가져간다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=50)
    unique_key = models.CharField(max_length=200, unique=True)  # 같은 일은 한 번만 등록
    payload = models.JSONField(default=dict)
    status = models.CharField(max_length=12, default="QUEUED")
    attempts = models.IntegerField(default=0)
    max_attempts = models.IntegerField(default=5)
    run_after = models.DateTimeField(default=timezone.now)
    lease_until = models.DateTimeField(null=True)
    last_error_code = models.CharField(max_length=100, blank=True)  # 예외 종류만. 메시지·본문은 남기지 않는다
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [models.Index(fields=["status", "run_after"])]
