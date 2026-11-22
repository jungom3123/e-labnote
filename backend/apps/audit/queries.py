"""업무 감사 조회 (FR-013). 운영 로그와 별개이며 본문을 복제하지 않는다. 조회는 읽기 전용."""
import datetime as dt
from uuid import UUID

from apps.audit.models import AuditEvent
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, ResourceRef
from apps.core.errors import ValidationFailedError

PAGE = 100


def _project_resource_ids(project_id: UUID) -> set:
    """프로젝트에 속한 자원 ID. ponytail: 프로젝트 단위 IN 목록 — 기록이 매우 많아지면 이벤트에 project_id 열을 추가한다."""
    from apps.catalog.models import Experiment, FormulationTable, Sample
    from apps.comments.models import Comment
    from apps.notes.models import Note, NoteRevision

    note_ids = set(Note.objects.filter(project_id=project_id).values_list("id", flat=True))
    return (
        {project_id}
        | note_ids
        | set(NoteRevision.objects.filter(note_id__in=note_ids).values_list("id", flat=True))
        | set(Comment.objects.filter(note_id__in=note_ids).values_list("id", flat=True))
        | set(Experiment.objects.filter(project_id=project_id).values_list("id", flat=True))
        | set(Sample.objects.filter(experiment__project_id=project_id).values_list("id", flat=True))
        | set(FormulationTable.objects.filter(project_id=project_id).values_list("id", flat=True))
    )


def _labels(events) -> dict:
    """화면에 보일 대상 이름(번호·코드·이름). 종류마다 한 번 조회하고, 모르는 종류나 지워진 대상은 빠진다(화면이 ID 앞부분을 쓴다)."""
    from apps.accounts.models import User
    from apps.analytics.models import SavedComparison
    from apps.assets.models import AssetVersion
    from apps.catalog.models import Experiment, Formulation, FormulationTable, Material
    from apps.comments.models import Comment
    from apps.measurements.models import MeasurementItem, MeasurementTemplate
    from apps.notes.models import Note, NoteRevision
    from apps.projects.models import Folder, Project

    fields = {
        "note": (Note, "display_number"), "note_revision": (NoteRevision, "note__display_number"),
        "comment": (Comment, "note__display_number"), "experiment": (Experiment, "code"), "project": (Project, "code"),
        "user": (User, "display_name"), "material": (Material, "code"), "formulation": (Formulation, "code"),
        "formulation_table": (FormulationTable, "name"), "folder": (Folder, "name"), "comparison": (SavedComparison, "name"),
        "measurement_item": (MeasurementItem, "name"), "measurement_template": (MeasurementTemplate, "name"),
        "asset_version": (AssetVersion, "original_filename"),
    }
    ids: dict = {}
    for e in events:
        if e.resource_type in fields:
            ids.setdefault(e.resource_type, set()).add(e.resource_id)
    labels = {}
    for rtype, rids in ids.items():
        model, field = fields[rtype]
        labels.update({(rtype, rid): text for rid, text in model.objects.filter(id__in=rids).values_list("id", field)})
    return labels


def list_events(actor: ActorContext, filters: dict) -> list:
    """SYSTEM audit.read는 전체, PROJECT audit.read는 그 프로젝트 자원의 이벤트만."""
    from apps.accounts.models import User

    qs = AuditEvent.objects.all()
    if filters.get("project_id"):
        try:
            pid = UUID(str(filters["project_id"]))
        except ValueError:
            raise ValidationFailedError(fields={"project_id": "ID 형식이 올바르지 않아요."})
        authorize(actor, "audit.read", ResourceRef("project", pid))
        qs = qs.filter(resource_id__in=_project_resource_ids(pid))
    else:
        authorize(actor, "audit.read", SYSTEM)
    if filters.get("action"):
        qs = qs.filter(action=filters["action"])
    if filters.get("before"):
        try:
            qs = qs.filter(at__lt=dt.datetime.fromisoformat(filters["before"]))
        except ValueError:
            raise ValidationFailedError(fields={"before": "ISO 8601 시각이어야 해요."})
    from apps.assets.services import hidden_versions
    from apps.catalog.experiments import visible
    from apps.catalog.models import Experiment

    # 볼 수 없는 초안 실험과 제출 전 첨부 원본의 기록은 본문 대신 흔적도 보이지 않는다(A-69·O-36)
    qs = qs.exclude(resource_type="experiment", resource_id__in=Experiment.objects.exclude(id__in=visible(actor).values("id")).values("id"))
    from django.db.models import Q

    from apps.notes.models import Note

    # 제출한 적 없는 보고서 초안의 기록은 작성자·담당자만 본다(A-69)
    qs = qs.exclude(resource_type="note", resource_id__in=Note.objects.filter(latest_submitted_revision_id__isnull=True)
                    .exclude(Q(author_user_id=actor.user_id) | Q(responsible_user_id=actor.user_id)).values("id"))
    qs = qs.exclude(resource_type="asset_version", resource_id__in=hidden_versions(actor.user_id).values("id"))
    events = list(qs.order_by("-at")[:PAGE])
    names = dict(User.objects.filter(id__in={e.actor_id for e in events if e.actor_id}).values_list("id", "display_name"))
    labels = _labels(events)
    return [
        {"id": str(e.id), "at": e.at.isoformat(), "actor_id": str(e.actor_id) if e.actor_id else None,
         "actor_name": names.get(e.actor_id), "action": e.action, "resource_type": e.resource_type,
         "resource_id": str(e.resource_id), "resource_label": labels.get((e.resource_type, e.resource_id)), "reason": e.reason, "before_ref": e.before_ref, "after_ref": e.after_ref,
         "request_id": e.request_id}
        for e in events
    ]
