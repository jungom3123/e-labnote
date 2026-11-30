"""티켓 목록·상세·만들기·고치기·보드 이동·삭제 (FR-034, A-216·A-217, D-86·D-87)."""
from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef
from apps.core.errors import NotFoundError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import date_or_none, uuid_of
from apps.projects.models import Project
from apps.tickets.models import PRIORITIES, STATUSES, Ticket, TicketCounter

MAX_TITLE = 200
RANK_STEP = 1024
EDITABLE = {"title", "status", "priority", "assignee_id", "start_date", "due_date", "description"}
SORTS = {"key", "due", "priority", "assignee", "status", "updated", "rank"}


def _ref(t: Ticket) -> ResourceRef:
    return ResourceRef("ticket", t.id)


def key_of(t: Ticket) -> str:
    return f"{t.project.code}-{t.seq}"


def _person(u):
    return {"id": str(u.id), "name": u.display_name, "initials": u.initials} if u else None


def _view(t: Ticket) -> dict:
    return {
        "id": str(t.id), "key": key_of(t), "title": t.title, "status": t.status, "priority": t.priority,
        "project": {"id": str(t.project_id), "code": t.project.code, "name": t.project.name},
        "assignee": _person(t.assignee), "reporter": _person(t.reporter),
        "start_date": t.start_date.isoformat() if t.start_date else None,
        "due_date": t.due_date.isoformat() if t.due_date else None,
        "description": t.description_json or None, "board_rank": t.board_rank, "row_version": t.row_version,
        "created_at": t.created_at.isoformat(), "updated_at": t.updated_at.isoformat(), "deleted": t.deleted_at is not None,
    }


def _qs():
    return Ticket.objects.select_related("project", "assignee", "reporter")


def _by_key(key: str) -> Ticket:
    code, _, seq = str(key).strip().rpartition("-")
    if not code or not seq.isdigit():
        raise NotFoundError()
    t = _qs().filter(project__code__iexact=code, seq=int(seq)).first()
    if t is None:
        raise NotFoundError()
    return t


def _writable(t_project: Project) -> None:
    if t_project.status == "ARCHIVED":
        raise StateConflictError("보관된 프로젝트의 티켓은 바꿀 수 없어요.")


def _title(value) -> str:
    title = str(value or "").strip()
    if not title or len(title) > MAX_TITLE:
        raise ValidationFailedError(fields={"title": f"제목을 {MAX_TITLE}자 이내로 입력하세요."})
    return title


def _choice(value, allowed, field):
    if value not in allowed:
        raise ValidationFailedError(fields={field: "고를 수 있는 값이 아니에요."})
    return value


def _assignee(value):
    from apps.accounts.models import User

    if value in (None, ""):
        return None
    u = User.objects.filter(id=uuid_of(value, "assignee_id"), is_active=True).first()
    if u is None:
        raise ValidationFailedError(fields={"assignee_id": "담당자를 찾을 수 없어요."})
    return u


def _description(value):
    from apps.notes.body import validate

    if value in (None, ""):
        return {}
    return validate(value)  # 보고서 본문과 같은 허용 노드(멘션 포함, FR-035)


def _check_dates(start, due) -> None:
    if start and due and due < start:
        raise ValidationFailedError(fields={"due_date": "마감일은 시작일보다 앞일 수 없어요."})


def _end_rank(project_id, status, exclude=None) -> int:
    qs = Ticket.objects.filter(project_id=project_id, status=status, deleted_at=None)
    if exclude:
        qs = qs.exclude(id=exclude)
    return (qs.aggregate(m=Max("board_rank"))["m"] or 0) + RANK_STEP


# ---- 조회 ----

def _sort_key(sort: str):
    if sort == "due":
        return lambda t: t.due_date
    if sort == "priority":
        return lambda t: PRIORITIES.index(t.priority)
    if sort == "assignee":
        return lambda t: t.assignee.display_name if t.assignee else None
    if sort == "status":
        return lambda t: STATUSES.index(t.status)
    if sort == "updated":
        return lambda t: t.updated_at
    if sort == "rank":
        return lambda t: (STATUSES.index(t.status), t.board_rank)
    return lambda t: (t.project.code, t.seq)


def list_tickets(actor: ActorContext, *, project_id=None, status=None, assignee=None, sort="key", direction=None) -> list:
    authorize(actor, "tickets.read", SYSTEM)
    if sort not in SORTS:
        raise ValidationFailedError(fields={"sort": "정렬할 수 없는 칸이에요."})
    qs = _qs().filter(deleted_at=None)
    if project_id:
        qs = qs.filter(project_id=uuid_of(project_id, "project_id"))
    if status:
        qs = qs.filter(status=_choice(status, STATUSES, "status"))
    if assignee == "none":
        qs = qs.filter(assignee=None)
    elif assignee:
        qs = qs.filter(assignee_id=uuid_of(assignee, "assignee_id"))
    rows = list(qs)
    # 빈 마감일·빈 담당자는 방향과 관계없이 맨 뒤(D-86). 키·바꾼 때는 기본이 내림차순(새것 먼저)
    desc = direction == "desc" if direction else sort in ("key", "updated")
    key = _sort_key(sort)
    present = sorted((t for t in rows if key(t) is not None), key=key, reverse=desc)
    return [_view(t) for t in present + [t for t in rows if key(t) is None]]


def get_ticket(actor: ActorContext, key: str) -> dict:
    authorize(actor, "tickets.read", SYSTEM)
    return _view(_by_key(key))


def ticket_for_comments(actor: ActorContext, key: str) -> Ticket:
    """댓글·백링크가 붙을 티켓(삭제된 티켓은 없는 것으로 본다)."""
    authorize(actor, "tickets.read", SYSTEM)
    t = _by_key(key)
    if t.deleted_at:
        raise NotFoundError()
    return t


def list_assignees(actor: ActorContext) -> list:
    from apps.accounts.models import User

    authorize(actor, "tickets.read", SYSTEM)
    return [_person(u) for u in User.objects.filter(is_active=True).order_by("display_name", "login_name")]


# ---- 쓰기 ----

def create_ticket(actor: ActorContext, data: dict, meta: CommandMeta) -> dict:
    authorize(actor, "tickets.write", SYSTEM)
    project = Project.objects.filter(id=uuid_of(data.get("project_id"), "project_id")).first()
    if project is None:
        raise ValidationFailedError(fields={"project_id": "프로젝트를 찾을 수 없어요."})
    _writable(project)
    title = _title(data.get("title"))
    priority = _choice(data.get("priority") or "MEDIUM", PRIORITIES, "priority")
    assignee = _assignee(data.get("assignee_id"))
    start, due = date_or_none(data.get("start_date"), "start_date"), date_or_none(data.get("due_date"), "due_date")
    _check_dates(start, due)
    description = _description(data.get("description"))

    def apply():
        counter, _ = TicketCounter.objects.select_for_update().get_or_create(project=project)
        counter.last_seq += 1
        counter.save()
        t = Ticket.objects.create(
            project=project, seq=counter.last_seq, title=title, priority=priority, assignee=assignee, reporter_id=actor.user_id,
            start_date=start, due_date=due, description_json=description, board_rank=_end_rank(project.id, "TODO"),
        )
        append_event(actor, "ticket.created", _ref(t), meta, after_ref=f"{project.code}-{t.seq}")
        if description:
            from apps.mentions.backlinks import post_backlinks

            post_backlinks(actor, "ticket", key_of(t), None, description, meta)
        return t.id, t.row_version

    payload = {k: str(data.get(k) or "") for k in ("project_id", "title", "priority", "assignee_id", "start_date", "due_date")}
    with transaction.atomic():
        r = run_once(actor, "tickets.create", str(project.id), meta, payload, apply)
    return {"id": str(r.resource_id), "key": key_of(_qs().get(id=r.resource_id)), "replayed": r.replayed}


def _locked(t: Ticket, expected_version: int) -> Ticket:
    locked = _qs().select_for_update(of=("self",)).get(id=t.id)
    if locked.row_version != expected_version:
        raise StateConflictError()
    if locked.deleted_at:
        raise StateConflictError("삭제된 티켓이에요.")
    return locked


def update_ticket(actor: ActorContext, key: str, changes: dict, expected_version: int, meta: CommandMeta) -> MutationResult:
    authorize(actor, "tickets.write", SYSTEM)
    t = _by_key(key)
    _writable(t.project)
    unknown = set(changes) - EDITABLE
    if unknown:
        raise ValidationFailedError(fields={k: "바꿀 수 없는 항목이에요." for k in unknown})
    clean = {}
    if "title" in changes:
        clean["title"] = _title(changes["title"])
    if "status" in changes:
        clean["status"] = _choice(changes["status"], STATUSES, "status")
    if "priority" in changes:
        clean["priority"] = _choice(changes["priority"], PRIORITIES, "priority")
    if "assignee_id" in changes:
        clean["assignee"] = _assignee(changes["assignee_id"])
    for f in ("start_date", "due_date"):
        if f in changes:
            clean[f] = date_or_none(changes[f], f)
    if "description" in changes:
        clean["description_json"] = _description(changes["description"])

    def apply():
        locked = _locked(t, expected_version)
        _check_dates(clean.get("start_date", locked.start_date), clean.get("due_date", locked.due_date))
        if clean.get("status", locked.status) != locked.status:
            locked.board_rank = _end_rank(locked.project_id, clean["status"], exclude=locked.id)
        before = locked.description_json
        for k, v in clean.items():
            setattr(locked, k, v)
        locked.row_version += 1
        locked.save()
        append_event(actor, "ticket.updated", _ref(locked), meta, after_ref=",".join(sorted(changes)))
        if "description_json" in clean:  # 티켓은 제출이 없어 설명을 저장할 때 백링크를 단다(D-90)
            from apps.mentions.backlinks import post_backlinks

            post_backlinks(actor, "ticket", key_of(locked), before, locked.description_json, meta)
        return locked.id, locked.row_version

    with transaction.atomic():
        return run_once(actor, "tickets.update", str(t.id), meta, {"c": {k: str(v) for k, v in changes.items()}, "v": expected_version}, apply)


def move_ticket(actor: ActorContext, key: str, status: str, before_key, expected_version: int, meta: CommandMeta) -> MutationResult:
    """보드 이동: 상태를 바꾸고 before_key 카드 앞(없으면 열 끝)에 놓는다. 그 열의 순서만 다시 매긴다."""
    authorize(actor, "tickets.write", SYSTEM)
    t = _by_key(key)
    _writable(t.project)
    status = _choice(status, STATUSES, "status")
    before = _by_key(before_key) if before_key else None
    if before and (before.project_id != t.project_id or before.id == t.id):
        raise ValidationFailedError(fields={"before_key": "같은 프로젝트의 다른 티켓이어야 해요."})

    def apply():
        locked = _locked(t, expected_version)
        column = list(Ticket.objects.select_for_update().filter(project_id=t.project_id, status=status, deleted_at=None)
                      .exclude(id=t.id).order_by("board_rank", "seq"))
        at = next((i for i, c in enumerate(column) if before and c.id == before.id), len(column))
        column.insert(at, locked)
        for i, c in enumerate(column, 1):
            if c.id != locked.id and c.board_rank != i * RANK_STEP:
                Ticket.objects.filter(id=c.id).update(board_rank=i * RANK_STEP)
        locked.status, locked.board_rank = status, (at + 1) * RANK_STEP
        locked.row_version += 1
        locked.save()
        append_event(actor, "ticket.updated", _ref(locked), meta, after_ref=f"status:{status}")
        return locked.id, locked.row_version

    with transaction.atomic():
        return run_once(actor, "tickets.move", str(t.id), meta, {"s": status, "b": str(before_key or ""), "v": expected_version}, apply)


def delete_ticket(actor: ActorContext, key: str, meta: CommandMeta) -> None:
    t = _by_key(key)
    authorize(actor, "tickets.delete", _ref(t), owner_id=t.reporter_id)
    _writable(t.project)
    with transaction.atomic():
        if Ticket.objects.filter(id=t.id, deleted_at=None).update(deleted_at=timezone.now()):
            append_event(actor, "ticket.deleted", _ref(t), meta, before_ref=key_of(t))
