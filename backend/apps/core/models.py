from django.conf import settings
from django.db import models


class ImmutableModel(models.Model):
    """생성 후 수정·삭제 불가 (제출본·원본 버전·감사기록 등).

    ponytail: 앱 수준 차단만. QuerySet.update/raw SQL은 막지 못함 → PostgreSQL 도입 시 트리거·권한 회수로 보강.
    """

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError(f"{type(self).__name__}는 수정할 수 없다.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError(f"{type(self).__name__}는 삭제할 수 없다.")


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
