import uuid

from django.conf import settings
from django.db import models


class PermissionGrant(models.Model):
    """명시적 허용만 저장한다. 체크 해제는 행 삭제(변경 이력은 감사기록)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="grants")
    action = models.CharField(max_length=64)
    scope_type = models.CharField(max_length=16)  # SYSTEM/PROJECT/COLLECTION
    scope_id = models.UUIDField(null=True)  # SYSTEM이면 NULL
    ownership = models.CharField(max_length=8, default="ANY")  # SELF/ANY

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["user", "action", "scope_type", "scope_id", "ownership"], name="uniq_grant"
            ),
            models.CheckConstraint(
                condition=models.Q(scope_type="SYSTEM", scope_id__isnull=True)
                | (models.Q(scope_type__in=["PROJECT", "COLLECTION"]) & models.Q(scope_id__isnull=False)),
                name="grant_scope_shape",
            ),
            models.CheckConstraint(condition=models.Q(ownership__in=["SELF", "ANY"]), name="grant_ownership"),
        ]
