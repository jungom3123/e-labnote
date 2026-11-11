"""노트 (데이터 모델 §6). 노트 ID·화면 번호는 서버가 발급하고 영구 유지한다."""
import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q


class NoteCounter(models.Model):
    """프로젝트별 화면 번호 발급기. 행 잠금으로 동시 발급 충돌을 막는다."""

    project = models.OneToOneField("projects.Project", on_delete=models.PROTECT, primary_key=True, related_name="+")
    last_seq = models.IntegerField(default=0)


class ReportCounter(models.Model):
    """(이니셜, 날짜)별 보고서 번호 발급기(A-84). 행 잠금으로 동시 발급 충돌을 막는다. 키가 사용자가 아니라 이니셜이다."""

    initials = models.CharField(max_length=5)
    day = models.DateField()
    last_seq = models.IntegerField(default=0)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["initials", "day"], name="uniq_report_counter")]


class Note(models.Model):
    WORKFLOW = ["DRAFT", "SUBMITTED", "RETURNED", "FINALIZED"]
    LIFECYCLE = ["ACTIVE", "ARCHIVED", "VOID"]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    project = models.ForeignKey("projects.Project", null=True, on_delete=models.PROTECT, related_name="notes")  # 새 보고서는 NULL(A-51), 옛 노트는 값 유지
    seq = models.IntegerField()
    display_number = models.CharField(max_length=80)
    author_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")  # 최초 작성자
    responsible_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")  # 현재 담당자
    workflow_state = models.CharField(max_length=10, default="DRAFT")
    lifecycle_state = models.CharField(max_length=10, default="ACTIVE")
    latest_submitted_revision_id = models.UUIDField(null=True)
    latest_finalized_revision_id = models.UUIDField(null=True)
    copied_from = models.ForeignKey("self", null=True, on_delete=models.PROTECT, related_name="+")
    copy_mode = models.CharField(max_length=20, null=True)  # NEW_EXPERIMENT / FOLLOW_UP (T18)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["project", "seq"], name="uniq_note_seq"),
            models.UniqueConstraint(fields=["display_number"], name="uniq_note_display_number"),
            models.CheckConstraint(condition=Q(workflow_state__in=["DRAFT", "SUBMITTED", "RETURNED", "FINALIZED"]), name="note_workflow"),
            models.CheckConstraint(condition=Q(lifecycle_state__in=["ACTIVE", "ARCHIVED", "VOID"]), name="note_lifecycle"),
        ]


def _number_state(prefix, ref, reason):
    """UNSET: 참조·사유 없음 / LINKED: 참조만 / NONE: 사유만."""
    return (
        Q(**{f"{prefix}_state": "UNSET", f"{ref}__isnull": True, f"{reason}__isnull": True})
        | Q(**{f"{prefix}_state": "LINKED", f"{ref}__isnull": False, f"{reason}__isnull": True})
        | Q(**{f"{prefix}_state": "NONE", f"{ref}__isnull": True, f"{reason}__isnull": False})
    )


class NoteWorkingCopy(models.Model):
    """노트당 하나의 작업 초안. 초안에서는 빈 제목·UNSET을 허용하고 제출 때 검사한다."""

    note = models.OneToOneField(Note, on_delete=models.PROTECT, primary_key=True, related_name="draft")
    base_revision_id = models.UUIDField(null=True)
    row_version = models.IntegerField(default=0)
    title = models.CharField(max_length=300, blank=True)
    work_date = models.DateField()
    purpose = models.TextField(blank=True)
    result_summary = models.TextField(blank=True)
    result_status = models.CharField(max_length=12, blank=True)
    interpretation = models.TextField(blank=True)
    formulation_description = models.TextField(blank=True)
    body_json = models.JSONField(default=dict)
    body_schema_version = models.IntegerField(default=1)
    template_version = models.ForeignKey("templates.TemplateVersion", null=True, on_delete=models.PROTECT, related_name="+")
    primary_experiment_state = models.CharField(max_length=6, default="UNSET")
    primary_experiment = models.ForeignKey("catalog.Experiment", null=True, on_delete=models.PROTECT, related_name="draft_refs")
    experiment_none_reason = models.CharField(max_length=20, null=True)
    primary_formulation_state = models.CharField(max_length=6, default="UNSET")
    primary_formulation_version = models.ForeignKey("catalog.FormulationVersion", null=True, on_delete=models.PROTECT, related_name="+")
    formulation_none_reason = models.CharField(max_length=20, null=True)
    no_experiments = models.BooleanField(default=False)  # "이 보고서에는 실험이 없다"(명시적 없음, A-51)
    amendment_reason = models.TextField(blank=True)
    updated_at = models.DateTimeField(auto_now=True)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=_number_state("primary_experiment", "primary_experiment", "experiment_none_reason"), name="draft_experiment_state"
            ),
            models.CheckConstraint(
                condition=_number_state("primary_formulation", "primary_formulation_version", "formulation_none_reason"),
                name="draft_formulation_state",
            ),
        ]


class NoteExperiment(models.Model):
    """보고서의 포함한 실험 목록(작업 초안의 현재 상태). 제출된 실험만 들어간다(A-85).

    excerpts 한 건 = {"at": ISO 시각, "by": 사용자 ID, "parts": [...], "run_nos": [1, 3] 또는 null}."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note = models.ForeignKey(Note, on_delete=models.PROTECT, related_name="experiment_links")
    experiment = models.ForeignKey("catalog.Experiment", on_delete=models.PROTECT, related_name="report_links")
    excerpts = models.JSONField(default=list)
    added_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["note", "experiment"], name="uniq_note_experiment")]


class ResponsibilityTransfer(models.Model):
    """작성자 ID는 바꾸지 않고 현재 담당자만 인계한다."""

    object_type = models.CharField(max_length=20)
    object_id = models.UUIDField()
    from_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    to_user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    reason = models.TextField()
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    at = models.DateTimeField(auto_now_add=True)


class DraftCheckpoint(models.Model):
    """서버가 저장을 확인한 실제 변경마다의 전체 작업 스냅샷. 공식 개정번호가 아니다. 임의 정리하지 않는다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note = models.ForeignKey(Note, on_delete=models.PROTECT, related_name="checkpoints")
    working_copy_version = models.IntegerField()
    snapshot_json = models.JSONField()
    snapshot_hash = models.CharField(max_length=64)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    saved_at = models.DateTimeField(auto_now_add=True)
    request_key = models.CharField(max_length=200, blank=True)
    restored_from = models.ForeignKey("self", null=True, on_delete=models.PROTECT, related_name="+")

    class Meta:
        constraints = [models.UniqueConstraint(fields=["note", "working_copy_version"], name="uniq_checkpoint_version")]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError("체크포인트는 수정할 수 없다.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("체크포인트는 삭제하지 않는다.")


class DraftAttachment(models.Model):
    """작업 초안의 원본 첨부. 원본 버전을 고정해 참조한다. 원본 내려받기 권한은 별도로 유지된다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note = models.ForeignKey(Note, on_delete=models.PROTECT, related_name="attachments")
    asset_version = models.ForeignKey("assets.AssetVersion", on_delete=models.PROTECT, related_name="+")
    caption = models.CharField(max_length=300, blank=True)
    added_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["note", "asset_version"], name="uniq_draft_attachment")]


class NoteRevision(models.Model):
    """제출 때 만드는 불변 전체 스냅샷. 같은 노트 ID에서 v1, v2… 로 이어진다."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    note = models.ForeignKey(Note, on_delete=models.PROTECT, related_name="revisions")
    revision_no = models.IntegerField()
    base_revision = models.ForeignKey("self", null=True, on_delete=models.PROTECT, related_name="+")
    snapshot_schema_version = models.IntegerField(default=1)
    snapshot_json = models.JSONField()
    snapshot_hash = models.CharField(max_length=64)
    submitted_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    submitted_at = models.DateTimeField(auto_now_add=True)
    amendment_reason = models.TextField(blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["note", "revision_no"], name="uniq_revision_no")]

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise PermissionError("제출 개정본은 수정할 수 없다.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise PermissionError("제출 개정본은 삭제할 수 없다.")
