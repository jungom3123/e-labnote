import uuid

from django.conf import settings
from django.db import models

from apps.core.models import ImmutableModel


class Template(models.Model):
    """삭제하지 않고 사용 중지한다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    collection = models.ForeignKey("catalog.Collection", on_delete=models.PROTECT, related_name="templates")
    name = models.CharField(max_length=200)
    active = models.BooleanField(default=True)
    is_default = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["collection"], condition=models.Q(is_default=True), name="one_default_template"),
        ]

    def delete(self, *args, **kwargs):
        raise PermissionError("템플릿은 삭제하지 않고 사용 중지한다.")


class TemplateVersion(ImmutableModel):
    """노트는 생성 당시 이 버전의 기본 내용을 복사해 쓴다. 최신 버전이 기존 노트를 바꾸지 않는다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    template = models.ForeignKey(Template, on_delete=models.PROTECT, related_name="versions")
    version_no = models.IntegerField()
    schema_version = models.IntegerField(default=1)
    field_schema = models.JSONField(default=list)
    initial_body = models.JSONField(default=dict)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["template", "version_no"], name="uniq_template_version")]
