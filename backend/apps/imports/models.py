"""배합표 이관 원문과 노트 삽입 출처 (FR-021). 둘 다 생성 후 바꾸지 않는다."""
import uuid

from django.conf import settings
from django.db import models

from apps.core.models import ImmutableModel


class TablePaste(ImmutableModel):
    """기존 시트에서 붙여넣은 원문 그대로(고정 사본). 등록된 행의 출처."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    project = models.ForeignKey("projects.Project", on_delete=models.PROTECT, related_name="+")
    raw_text = models.TextField()
    raw_sha256 = models.CharField(max_length=64)
    unit = models.CharField(max_length=4)
    number_column = models.IntegerField()
    skipped_rows = models.JSONField(default=list)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)


class NoteTableInsert(ImmutableModel):
    """배합표에서 고른 행·열을 노트 본문 표로 넣은 기록(공개 이력)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note = models.ForeignKey("notes.Note", on_delete=models.PROTECT, related_name="+")
    source_project = models.ForeignKey("projects.Project", on_delete=models.PROTECT, related_name="+")
    formulation_version_ids = models.JSONField()
    column_ids = models.JSONField()
    columns_snapshot = models.JSONField()
    include_remark = models.BooleanField(default=False)
    draft_version_after = models.IntegerField()
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)


class ExtractionInsert(ImmutableModel):
    """첨부 추출 결과 중 사용자가 확인하고 고른 조각을 본문에 넣은 기록(T17)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note = models.ForeignKey("notes.Note", on_delete=models.PROTECT, related_name="+")
    asset_version = models.ForeignKey("assets.AssetVersion", on_delete=models.PROTECT, related_name="+")
    extractor_id = models.CharField(max_length=30)
    extractor_version = models.CharField(max_length=20)
    segment_ids = models.JSONField()
    locators = models.JSONField()
    draft_version_after = models.IntegerField()
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
