"""원본 보관 (데이터 모델 §8). 파일 바이트와 그 메타데이터는 불변, 검사·추출 상태는 별도 레코드."""
import uuid

from django.conf import settings
from django.db import models

from apps.core.models import ImmutableModel


def _id():
    return models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)


class UploadSession(models.Model):
    """검사 전 격리 영역의 업로드. 완료 전에는 AssetVersion이 없다."""

    id = _id()
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    collection = models.ForeignKey("catalog.Collection", on_delete=models.PROTECT, related_name="+")
    asset = models.ForeignKey("Asset", null=True, on_delete=models.PROTECT, related_name="+")  # 새 버전 업로드
    filename = models.CharField(max_length=200)
    declared_type = models.CharField(max_length=10)
    declared_size = models.BigIntegerField()
    received_size = models.BigIntegerField(null=True)
    sha256 = models.CharField(max_length=64, blank=True)
    state = models.CharField(max_length=10, default="OPEN")  # OPEN/RECEIVED/COMPLETED
    version = models.ForeignKey("AssetVersion", null=True, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)


class Asset(models.Model):
    """논리 파일. 원본 다운로드 권한의 대상(자료 묶음 범위)."""

    id = _id()
    collection = models.ForeignKey("catalog.Collection", on_delete=models.PROTECT, related_name="assets")
    owner_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    display_name = models.CharField(max_length=200)
    created_at = models.DateTimeField(auto_now_add=True)

    def delete(self, *args, **kwargs):
        raise PermissionError("원본은 삭제하지 않는다(보존 정책 O-07 전).")


class AssetVersion(ImmutableModel):
    id = _id()
    asset = models.ForeignKey(Asset, on_delete=models.PROTECT, related_name="versions")
    version_no = models.IntegerField()
    original_filename = models.CharField(max_length=200)
    storage_key = models.CharField(max_length=200)  # 내용 주소(sha256) 기반, 쓰기 1회
    byte_size = models.BigIntegerField()
    sha256 = models.CharField(max_length=64)
    declared_type = models.CharField(max_length=10)
    uploaded_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["asset", "version_no"], name="uniq_asset_version")]


class AssetScan(models.Model):
    STATES = ["PENDING", "CLEAN", "QUARANTINED", "FAILED"]

    asset_version = models.OneToOneField(AssetVersion, on_delete=models.PROTECT, related_name="scan")
    state = models.CharField(max_length=12, default="PENDING")
    detected_type = models.CharField(max_length=10, blank=True)
    engine = models.CharField(max_length=50, blank=True)
    error_code = models.CharField(max_length=50, blank=True)
    scanned_at = models.DateTimeField(null=True)


class ExtractionArtifact(models.Model):
    """원본과 분리된 추출본. 같은 원본·추출기 버전 조합은 하나만."""

    id = _id()
    asset_version = models.ForeignKey(AssetVersion, on_delete=models.PROTECT, related_name="extractions")
    extractor_id = models.CharField(max_length=30)
    extractor_version = models.CharField(max_length=20)
    status = models.CharField(max_length=12)  # SUCCEEDED/FAILED/UNSUPPORTED
    text_object_key = models.CharField(max_length=200, blank=True)
    error_code = models.CharField(max_length=50, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["asset_version", "extractor_id", "extractor_version"], name="uniq_extraction"),
        ]
