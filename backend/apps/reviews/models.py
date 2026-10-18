"""검토·내부 확인 서명 (데이터 모델 §7). 외부 시점인증·인증서 서명이 아니다."""
import uuid

from django.conf import settings
from django.db import models

from apps.core.models import ImmutableModel


class ReviewRequest(models.Model):
    """한 제출 개정본에 지정 검토자 1인. OPEN → APPROVED/RETURNED 1회 전이."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note_revision = models.OneToOneField("notes.NoteRevision", on_delete=models.PROTECT, related_name="review")
    reviewer = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    status = models.CharField(max_length=10, default="OPEN")
    row_version = models.IntegerField(default=0)
    requested_at = models.DateTimeField(auto_now_add=True)
    decided_at = models.DateTimeField(null=True)


class ReviewDecision(ImmutableModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    review_request = models.ForeignKey(ReviewRequest, on_delete=models.PROTECT, related_name="decisions")
    decision = models.CharField(max_length=10)  # APPROVE/RETURN
    reason = models.TextField(blank=True)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    at = models.DateTimeField(auto_now_add=True)


class InternalAttestation(ImmutableModel):
    """사용자·당시 표시명·의사표시·대상 개정본 해시·서버 시각·재인증 이벤트를 연결한다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note_revision = models.ForeignKey("notes.NoteRevision", on_delete=models.PROTECT, related_name="attestations")
    content_hash = models.CharField(max_length=64)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    actor_name_snapshot = models.CharField(max_length=150)
    kind = models.CharField(max_length=20)  # AUTHOR_SUBMIT/REVIEW_APPROVE
    statement_version = models.CharField(max_length=20)
    auth_event = models.ForeignKey("accounts.AuthenticationEvent", on_delete=models.PROTECT, related_name="+")
    occurred_at = models.DateTimeField(auto_now_add=True)
