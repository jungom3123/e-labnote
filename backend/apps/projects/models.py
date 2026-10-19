import uuid

from django.conf import settings
from django.db import models
from django.db.models.functions import Lower


class Folder(models.Model):
    """화면 분류 전용. 권한을 상속하지 않는다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100)
    parent = models.ForeignKey("self", null=True, on_delete=models.PROTECT, related_name="children")
    display_order = models.IntegerField(default=0)


class Project(models.Model):
    """기록 테이블은 Project를 PROTECT로 참조한다 → 기록 있는 프로젝트는 DB가 삭제를 거부."""

    STATUSES = ["ACTIVE", "CLOSED", "ARCHIVED"]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    code = models.CharField(max_length=50)  # 생성 후 변경하지 않음
    name = models.CharField(max_length=200)
    folder = models.ForeignKey(Folder, null=True, on_delete=models.SET_NULL, related_name="projects")
    status = models.CharField(max_length=10, default="ACTIVE")
    # 배합번호 형식(A-22): HASH `# 21` / F `F1` / PROJECT_EXP `코드-실험번호-일련번호`. 첫 발급 뒤 변경 불가.
    formulation_format = models.CharField(max_length=20, null=True, blank=True)
    is_common = models.BooleanField(default=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    row_version = models.IntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(Lower("code"), name="uniq_project_code_ci"),
            models.UniqueConstraint(fields=["is_common"], condition=models.Q(is_common=True), name="one_common_project"),
            models.CheckConstraint(condition=models.Q(status__in=["ACTIVE", "CLOSED", "ARCHIVED"]), name="project_status"),
        ]


class ProjectMembership(models.Model):
    """참여자 표시용. 권한을 부여하지 않는다(권한은 PermissionGrant)."""

    project = models.ForeignKey(Project, on_delete=models.CASCADE, related_name="memberships")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    active = models.BooleanField(default=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["project", "user"], name="uniq_membership")]
