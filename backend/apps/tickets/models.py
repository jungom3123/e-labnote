import uuid

from django.conf import settings
from django.db import models
from django.db.models import F, Q

STATUSES = ["TODO", "DOING", "DONE"]  # A-217
PRIORITIES = ["HIGHEST", "HIGH", "MEDIUM", "LOW"]  # D-86, 높은 것부터


class TicketCounter(models.Model):
    """프로젝트별 마지막 티켓 번호. 삭제해도 줄이지 않아 번호를 다시 쓰지 않는다(D-86)."""

    project = models.OneToOneField("projects.Project", on_delete=models.PROTECT, primary_key=True, related_name="+")
    last_seq = models.IntegerField(default=0)


class Ticket(models.Model):
    """티켓(FR-034, A-216). 키는 `프로젝트코드-seq`. 삭제는 deleted_at 표시만(D-87)."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    project = models.ForeignKey("projects.Project", on_delete=models.PROTECT, related_name="tickets")
    seq = models.IntegerField()
    title = models.CharField(max_length=200)
    status = models.CharField(max_length=5, default="TODO")
    priority = models.CharField(max_length=7, default="MEDIUM")
    assignee = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.PROTECT, related_name="+")
    reporter = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    start_date = models.DateField(null=True)
    due_date = models.DateField(null=True)
    description_json = models.JSONField(default=dict)
    board_rank = models.IntegerField(default=0)
    deleted_at = models.DateTimeField(null=True)
    row_version = models.IntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["project", "seq"], name="uniq_ticket_seq"),
            models.CheckConstraint(condition=Q(status__in=STATUSES), name="ticket_status"),
            models.CheckConstraint(condition=Q(priority__in=PRIORITIES), name="ticket_priority"),
            models.CheckConstraint(
                condition=Q(start_date__isnull=True) | Q(due_date__isnull=True) | Q(due_date__gte=F("start_date")),
                name="ticket_due_after_start",
            ),
        ]
