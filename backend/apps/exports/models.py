import uuid

from django.conf import settings
from django.db import models


class ExportJob(models.Model):
    """대상 개정본을 요청 시점에 고정한다. 생성과 내려받기 각각 현재 권한을 다시 검사한다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    requester = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    scope_type = models.CharField(max_length=10)  # NOTE/PROJECT
    scope_id = models.UUIDField()
    project_id = models.UUIDField(null=True)  # 프로젝트 없는 보고서(T32)는 NULL
    mode = models.CharField(max_length=10, default="GENERAL")  # GENERAL/ARCHIVE(보존용 전체)
    include_attachments = models.BooleanField(default=False)
    include_history = models.BooleanField(default=False)
    fixed_revision_ids = models.JSONField(default=list)
    status = models.CharField(max_length=10, default="QUEUED")
    package_key = models.CharField(max_length=200, blank=True)
    package_hash = models.CharField(max_length=64, blank=True)
    restriction_manifest = models.JSONField(default=list)
    complete = models.BooleanField(default=False)
    error_code = models.CharField(max_length=50, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(null=True)
