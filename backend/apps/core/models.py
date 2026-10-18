from django.conf import settings
from django.db import models


class IdempotencyRecord(models.Model):
    """요청키 1회 처리 영수증. 요청 본문은 저장하지 않고 해시만 남긴다."""

    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    action = models.CharField(max_length=100)
    target_key = models.CharField(max_length=200)
    request_key = models.CharField(max_length=200)
    payload_hash = models.CharField(max_length=64)
    outcome_id = models.UUIDField()
    outcome_version = models.IntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["actor", "action", "target_key", "request_key"], name="uniq_idempotency"
            )
        ]
