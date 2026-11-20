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
    cleared_at = models.DateTimeField(null=True)  # 사용자가 정리한 시각(A-139). 행·dedup_key는 남겨 같은 알림이 다시 생기지 않게 한다
    created_at = models.DateTimeField(auto_now_add=True)


class NotificationPreference(models.Model):
    """사용자별 알림 설정(A-33). 끈 종류도 지우지 않고 목록에서만 숨긴다."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.PROTECT, related_name="+")
    muted_kinds = models.JSONField(default=list)
    auto_read_processed = models.BooleanField(default=True)
    hide_read_after_days = models.IntegerField(null=True)
    grouping = models.CharField(max_length=10, default="NOTE")
    show_unread_badge = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)
