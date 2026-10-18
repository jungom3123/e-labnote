import uuid

from django.conf import settings
from django.db import models


class Notification(models.Model):
    """앱 내 알림. 목록을 돌려주기 전에 대상 권한을 다시 검사한다(제목은 접근 가능할 때만)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    kind = models.CharField(max_length=30)  # REVIEW_REQUESTED/REVIEW_APPROVED/REVIEW_RETURNED
    target_type = models.CharField(max_length=30)
    target_id = models.UUIDField()
    dedup_key = models.CharField(max_length=200, unique=True)
    read_at = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)
