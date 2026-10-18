import uuid

from django.conf import settings
from django.db import models

from apps.core.models import ImmutableModel


class Comment(models.Model):
    """노트 의견. 특정 개정본에 대한 의견인지, 노트 전체의 후속 의견인지 구분한다. 확정 본문과 섞지 않는다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note = models.ForeignKey("notes.Note", on_delete=models.PROTECT, related_name="comments")
    target_revision = models.ForeignKey("notes.NoteRevision", null=True, on_delete=models.PROTECT, related_name="+")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    latest_version = models.IntegerField(default=1)
    withdrawn_at = models.DateTimeField(null=True)  # 철회 표시. 원문은 CommentRevision에 남는다
    created_at = models.DateTimeField(auto_now_add=True)


class CommentRevision(ImmutableModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    comment = models.ForeignKey(Comment, on_delete=models.PROTECT, related_name="revisions")
    version_no = models.IntegerField()
    text = models.TextField()
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["comment", "version_no"], name="uniq_comment_version")]
