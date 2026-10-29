import uuid

from django.conf import settings
from django.db import models


class Role(models.Model):
    """역할 정의. 이름이 PK라 백업 복구(upsert)에서 충돌하지 않는다. version은 낙관적 잠금."""

    name = models.CharField(max_length=32, primary_key=True)
    label = models.CharField(max_length=64)
    scope_type = models.CharField(max_length=16)  # SYSTEM/PROJECT
    version = models.IntegerField(default=1)
    updated_at = models.DateTimeField(auto_now=True)


class RoleGrant(models.Model):
    """역할의 권한 줄. 바꾸면 그 역할을 가진 모두에게 즉시 반영된다."""

    role = models.ForeignKey(Role, on_delete=models.CASCADE, related_name="grants")
    action = models.CharField(max_length=64)
    ownership = models.CharField(max_length=8, default="ANY")  # SELF/ANY

    class Meta:
        constraints = [models.UniqueConstraint(fields=["role", "action"], name="uniq_role_grant")]


class RoleAssignment(models.Model):
    """역할 지정. 시스템 역할이면 scope_id는 NULL, 프로젝트 역할이면 프로젝트 ID."""

    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="role_assignments")
    role = models.ForeignKey(Role, on_delete=models.PROTECT)
    scope_id = models.UUIDField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "role", "scope_id"], name="uniq_role_assignment"),
            # NULL은 서로 다른 값으로 취급되므로 시스템 역할 중복은 부분 제약으로 막는다.
            models.UniqueConstraint(
                fields=["user", "role"], condition=models.Q(scope_id__isnull=True), name="uniq_role_assignment_system"
            ),
        ]


class PermissionGrant(models.Model):
    """Custom 권한(역할에 더하는 ALLOW, 빼는 DENY). 체크 해제는 행 삭제(변경 이력은 감사기록)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="grants")
    action = models.CharField(max_length=64)
    scope_type = models.CharField(max_length=16)  # SYSTEM/PROJECT/COLLECTION
    scope_id = models.UUIDField(null=True)  # SYSTEM이면 NULL
    ownership = models.CharField(max_length=8, default="ANY")  # SELF/ANY
    effect = models.CharField(max_length=8, default="ALLOW")  # ALLOW/DENY

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["user", "action", "scope_type", "scope_id", "ownership", "effect"], name="uniq_grant"
            ),
            models.CheckConstraint(
                condition=models.Q(scope_type="SYSTEM", scope_id__isnull=True)
                | (models.Q(scope_type__in=["PROJECT", "COLLECTION"]) & models.Q(scope_id__isnull=False)),
                name="grant_scope_shape",
            ),
            models.CheckConstraint(condition=models.Q(ownership__in=["SELF", "ANY"]), name="grant_ownership"),
            models.CheckConstraint(condition=models.Q(effect__in=["ALLOW", "DENY"]), name="grant_effect"),
        ]
