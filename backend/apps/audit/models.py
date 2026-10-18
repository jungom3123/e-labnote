import uuid

from django.conf import settings
from django.db import models


class AuditEvent(models.Model):
    """추가 전용 업무 감사기록. 본문·암호·토큰은 넣지 않는다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")
    action = models.CharField(max_length=100)
    resource_type = models.CharField(max_length=50)
    resource_id = models.UUIDField()
    before_ref = models.CharField(max_length=200, blank=True)
    after_ref = models.CharField(max_length=200, blank=True)
    at = models.DateTimeField(auto_now_add=True)
    request_id = models.CharField(max_length=100)
    reason = models.TextField(blank=True)

    # ponytail: 앱 수준 차단만. QuerySet.update/raw SQL은 막지 못함 → PostgreSQL 도입 시 트리거·권한 회수로 보강.
    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError("감사기록은 수정할 수 없다.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("감사기록은 삭제할 수 없다.")
