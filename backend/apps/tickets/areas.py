"""세부 업무(트리 2단계): 목록·만들기·이름 바꾸기·순서·삭제 (FR-036, A-221·A-222, D-91)."""
from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import NotFoundError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import text, uuid_of
from apps.projects.models import Project
from apps.tickets.models import WorkArea

RANK_STEP = 1024


def _ref(a: WorkArea) -> ResourceRef:
    return ResourceRef("work_area", a.id)


def _view(a: WorkArea) -> dict:
    return {"id": str(a.id), "project_id": str(a.project_id), "name": a.name, "rank": a.rank,
            "created_by": str(a.created_by_id) if a.created_by_id else None}


def _writable(project: Project) -> None:
    if project.status == "ARCHIVED":
        raise StateConflictError("보관된 프로젝트의 티켓은 바꿀 수 없어요.")


def area_of(value, field="work_area_id") -> WorkArea:
    """티켓이 놓일 세부 업무. 없거나 지운 것이면 입력 오류다(티켓은 반드시 세부 업무 아래, A-222)."""
    if value in (None, ""):
        raise ValidationFailedError(fields={field: "세부 업무를 고르세요."})
    a = WorkArea.objects.select_related("project").filter(id=uuid_of(value, field), deleted_at=None).first()
    if a is None:
        raise ValidationFailedError(fields={field: "세부 업무를 찾을 수 없어요."})
    return a


def _get(area_id) -> WorkArea:
    a = WorkArea.objects.select_related("project").filter(id=uuid_of(area_id, "area_id"), deleted_at=None).first()
    if a is None:
        raise NotFoundError()
    return a


def list_areas(actor: ActorContext, project_id=None) -> list:
    authorize(actor, "tickets.read", SYSTEM)
    qs = WorkArea.objects.filter(deleted_at=None)
    if project_id:
        qs = qs.filter(project_id=uuid_of(project_id, "project_id"))
    return [_view(a) for a in qs.order_by("project_id", "rank", "created_at")]


def create_area(actor: ActorContext, data: dict, meta: CommandMeta) -> dict:
    authorize(actor, "tickets.write", SYSTEM)  # 행 추가는 누구나(A-223)
    project = Project.objects.filter(id=uuid_of(data.get("project_id"), "project_id")).first()
    if project is None:
        raise ValidationFailedError(fields={"project_id": "프로젝트를 찾을 수 없어요."})
    _writable(project)
    name = text(data.get("name"), "name", max_len=100)

    def apply():
        end = WorkArea.objects.filter(project=project, deleted_at=None).aggregate(m=Max("rank"))["m"] or 0
        a = WorkArea.objects.create(project=project, name=name, rank=end + RANK_STEP, created_by_id=actor.user_id)
        append_event(actor, "work_area.created", _ref(a), meta, after_ref=name)
        return a.id, 0

    with transaction.atomic():
        r = run_once(actor, "tickets.areas.create", str(project.id), meta, {"n": name}, apply)
    return {"id": str(r.resource_id), "replayed": r.replayed}


def rename_area(actor: ActorContext, area_id, name, meta: CommandMeta) -> None:
    authorize(actor, "tickets.write", SYSTEM)
    a = _get(area_id)
    _writable(a.project)
    name = text(name, "name", max_len=100)

    def apply():
        before = a.name
        WorkArea.objects.filter(id=a.id).update(name=name)
        append_event(actor, "work_area.renamed", _ref(a), meta, before_ref=before, after_ref=name)
        return a.id, 0

    with transaction.atomic():
        run_once(actor, "tickets.areas.rename", str(a.id), meta, {"n": name}, apply)


def move_area(actor: ActorContext, area_id, before_id, meta: CommandMeta) -> None:
    """끌어다 놓기(A-223): before_id 앞(없으면 끝)에 놓는다. 같은 프로젝트 안에서만."""
    authorize(actor, "tickets.write", SYSTEM)
    a = _get(area_id)
    _writable(a.project)
    before = _get(before_id) if before_id else None
    if before and (before.project_id != a.project_id or before.id == a.id):
        raise ValidationFailedError(fields={"before_id": "같은 프로젝트의 다른 세부 업무여야 해요."})

    def apply():
        rows = list(WorkArea.objects.select_for_update().filter(project_id=a.project_id, deleted_at=None)
                    .exclude(id=a.id).order_by("rank", "created_at"))
        at = next((i for i, x in enumerate(rows) if before and x.id == before.id), len(rows))
        rows.insert(at, a)
        for i, x in enumerate(rows, 1):
            if x.rank != i * RANK_STEP:
                WorkArea.objects.filter(id=x.id).update(rank=i * RANK_STEP)
        append_event(actor, "work_area.moved", _ref(a), meta, after_ref=str(at + 1))
        return a.id, 0

    with transaction.atomic():
        run_once(actor, "tickets.areas.move", str(a.id), meta, {"b": str(before_id or "")}, apply)


def delete_area(actor: ActorContext, area_id, meta: CommandMeta) -> None:
    """빈 세부 업무만 지운다. 만든 사람이나 관리자만(티켓 삭제와 같은 규칙, D-87)."""
    a = _get(area_id)
    authorize(actor, "tickets.delete", _ref(a), owner_id=a.created_by_id)
    _writable(a.project)
    with transaction.atomic():
        if a.tickets.filter(deleted_at=None).exists():
            raise StateConflictError("티켓이 있는 세부 업무는 지울 수 없어요. 티켓을 먼저 옮기거나 지우세요.")
        if WorkArea.objects.filter(id=a.id, deleted_at=None).update(deleted_at=timezone.now()):
            append_event(actor, "work_area.deleted", _ref(a), meta, before_ref=a.name)
