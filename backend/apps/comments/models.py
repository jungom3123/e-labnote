import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.models import ImmutableModel


class Comment(models.Model):
    """의견(댓글). 대상은 보고서·실험·티켓 중 하나(A-220). 보고서 의견은 특정 개정본 대상인지 노트 전체인지 구분한다.

    kind=BACKLINK는 멘션이 남긴 자동 댓글이다(D-90): source가 멘션한 곳이고 고치기·철회가 없다.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note = models.ForeignKey("notes.Note", null=True, on_delete=models.PROTECT, related_name="comments")
    experiment = models.ForeignKey("catalog.Experiment", null=True, on_delete=models.PROTECT, related_name="comments")
    ticket = models.ForeignKey("tickets.Ticket", null=True, on_delete=models.PROTECT, related_name="comments")
    kind = models.CharField(max_length=8, default="USER")
    source_kind = models.CharField(max_length=12, null=True)
    source_id = models.CharField(max_length=64, null=True)
    target_revision = models.ForeignKey("notes.NoteRevision", null=True, on_delete=models.PROTECT, related_name="+")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    latest_version = models.IntegerField(default=1)
    withdrawn_at = models.DateTimeField(null=True)  # 철회 표시. 원문은 CommentRevision에 남는다
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(note__isnull=False, experiment__isnull=True, ticket__isnull=True)
                | Q(note__isnull=True, experiment__isnull=False, ticket__isnull=True)
                | Q(note__isnull=True, experiment__isnull=True, ticket__isnull=False),
                name="comment_one_target",
            ),
            models.CheckConstraint(condition=Q(kind__in=["USER", "BACKLINK"]), name="comment_kind"),
        ]


class CommentRevision(ImmutableModel):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    comment = models.ForeignKey(Comment, on_delete=models.PROTECT, related_name="revisions")
    version_no = models.IntegerField()
    text = models.TextField()
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["comment", "version_no"], name="uniq_comment_version")]
