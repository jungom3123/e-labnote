import uuid

from django.conf import settings
from django.db import models


class SavedComparison(models.Model):
    """저장한 비교 표(T33, A-91~A-93). 구성만 저장한다 — 실험 행·값은 열 때마다 보는 사람의 열람 범위로 다시 읽는다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=100)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    formulation_ids = models.JSONField(default=list)
    item_ids = models.JSONField(default=list)
    excluded_run_ids = models.JSONField(default=list)  # 차시 ID. 존재 여부는 검사하지 않는다(남의 초안 차시를 알려 주지 않게)
    manual_rows = models.JSONField(default=list)  # 직접 입력 행 [{label, cells: {item_id: 원문}}] — 측정 기록이 아니다(A-93)
    row_version = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
