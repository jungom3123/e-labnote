import uuid

from django.db import models


class SearchDocument(models.Model):
    """검색 색인(파생 데이터). 원본 기록에서 언제든 다시 만들 수 있다. 범위 ID로 현재 권한을 걸러 조회한다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=10)  # NOTE(제출 개정본)/DRAFT(작업 초안)/ASSET(원본 추출본)
    owner_type = models.CharField(max_length=20)
    owner_id = models.UUIDField()
    note_id = models.UUIDField(null=True)
    project_id = models.UUIDField(null=True, db_index=True)
    collection_id = models.UUIDField(null=True, db_index=True)
    asset_version_id = models.UUIDField(null=True)
    revision_no = models.IntegerField(null=True)
    is_latest = models.BooleanField(default=True)
    state = models.CharField(max_length=12, blank=True)
    display_number = models.CharField(max_length=80, blank=True)
    title = models.CharField(max_length=300, blank=True)
    body_text = models.TextField(blank=True)
    codes = models.TextField(blank=True)  # " 코드1 코드2 " — 앞뒤 공백으로 정확 일치 판별
    work_date = models.DateField(null=True)
    author_id = models.UUIDField(null=True)
    responsible_id = models.UUIDField(null=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["owner_type", "owner_id"], name="uniq_search_owner")]
        indexes = [models.Index(fields=["kind", "is_latest"])]
