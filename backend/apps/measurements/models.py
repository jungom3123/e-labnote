import uuid

from django.conf import settings
from django.db import models

from apps.core.models import ImmutableModel
from apps.core.validation import item_key


class MeasurementItem(models.Model):
    """연구실 공통 측정 항목 마스터. 삭제하지 않고 사용 중지한다. created_by NULL = 이관으로 생긴 항목."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=200)
    key = models.CharField(max_length=320)
    unit = models.CharField(max_length=30, blank=True)
    kind = models.CharField(max_length=10)
    grade_options = models.JSONField(default=list)
    active = models.BooleanField(default=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["key"], name="uniq_measurement_item_key"),
            models.CheckConstraint(condition=models.Q(kind__in=["NUMBER", "GRADE", "TEXT"]), name="measurement_item_kind"),
        ]

    def save(self, *args, **kwargs):
        self.key = item_key(self.name, self.unit)
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("측정 항목은 삭제하지 않고 사용 중지한다.")


class MeasurementTemplate(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=200)
    active = models.BooleanField(default=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    def delete(self, *args, **kwargs):
        raise PermissionError("측정 템플릿은 삭제하지 않고 사용 중지한다.")


class MeasurementTemplateVersion(ImmutableModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    template = models.ForeignKey(MeasurementTemplate, on_delete=models.PROTECT, related_name="versions")
    version_no = models.IntegerField()
    item_ids = models.JSONField(default=list)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["template", "version_no"], name="uniq_measurement_template_version")]
