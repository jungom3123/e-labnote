"""티켓 목록·상세·만들기·고치기·보드 이동·트리 이동·삭제 (FR-034·FR-036, A-216·A-217·A-221~A-224, D-86·D-87·D-91)."""
import uuid

from django.db import transaction
from django.db.models import Max
from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize, has_role
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import date_or_none, uuid_of
from apps.projects.models import Project
from apps.tickets.areas import area_of
from apps.tickets.fields import merged_values
from apps.tickets.models import PRIORITIES, STATUSES, Ticket, TicketCounter

MAX_TITLE = 200
MAX_CO_ASSIGNEES = 20
RANK_STEP = 1024
EDITABLE = {"work_area_id", "title", "status", "priority", "assignee_id", "co_assignee_ids", "start_date", "due_date", "description", "custom"}
SORTS = {"key", "due", "priority", "assignee", "status", "updated", "rank", "tree"}
NEED_ASSIGNEE = "담당자를 정하세요."


def _ref(t: Ticket) -> ResourceRef:
    return ResourceRef("ticket", t.id)


def key_of(t: Ticket) -> str:
    return f"{t.project.code}-{t.seq}"


def _person(u):
    return {"id": str(u.id), "name": u.display_name, "initials": u.initials} if u else None


def _is_manager(actor: ActorContext) -> bool:
    return has_role(actor.user_id, "role.manager")


def _can(t: Ticket, actor: ActorContext, manager: bool) -> dict:
    """대표 담당자만 완료하고, 대표 담당자·관리자만 넘긴다(A-223). 대표가 없던 옛 티켓은 보고자도 정할 수 있다."""
    me, primary = actor.user_id, t.assignee_id
    return {
        "complete": primary is not None and primary == me,
        "transfer": manager or primary == me or (primary is None and t.reporter_id == me),
        "co_assignees": manager or primary == me or t.reporter_id == me,
    }


def _view(t: Ticket, can: dict = None) -> dict:
    co = sorted(t.co_assignees.all(), key=lambda u: (u.display_name, u.login_name))
    return {
        "id": str(t.id), "key": key_of(t), "title": t.title, "status": t.status, "priority": t.priority,
        "project": {"id": str(t.project_id), "code": t.project.code, "name": t.project.name},
        "work_area": {"id": str(t.work_area_id), "name": t.work_area.name}, "tree_rank": t.tree_rank,
        "assignee": _person(t.assignee), "co_assignees": [_person(u) for u in co], "reporter": _person(t.reporter),
        "custom": t.custom_values or {}, "can": can,
        "start_date": t.start_date.isoformat() if t.start_date else None,
        "due_date": t.due_date.isoformat() if t.due_date else None,
        "description": t.description_json or None, "board_rank": t.board_rank, "row_version": t.row_version,
        "created_at": t.created_at.isoformat(), "updated_at": t.updated_at.isoformat(), "deleted": t.deleted_at is not None,
    }


def _qs():
    return Ticket.objects.select_related("project", "work_area", "assignee", "reporter").prefetch_related("co_assignees")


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
    """대표 담당자는 반드시 있다(A-223)."""
    from apps.accounts.models import User

    if value in (None, ""):
        raise ValidationFailedError(NEED_ASSIGNEE, fields={"assignee_id": NEED_ASSIGNEE})
    u = User.objects.filter(id=uuid_of(value, "assignee_id"), is_active=True).first()
    if u is None:
        raise ValidationFailedError(fields={"assignee_id": "담당자를 찾을 수 없어요."})
    return u


def _co_assignees(value) -> list:
    from apps.accounts.models import User

    if value in (None, ""):
        return []
    if not isinstance(value, list) or len(value) > MAX_CO_ASSIGNEES:
        raise ValidationFailedError(fields={"co_assignee_ids": f"공동 담당자는 {MAX_CO_ASSIGNEES}명까지예요."})
    ids = {uuid_of(v, "co_assignee_ids") for v in value}
    users = list(User.objects.filter(id__in=ids, is_active=True))
    if len(users) != len(ids):
        raise ValidationFailedError(fields={"co_assignee_ids": "담당자를 찾을 수 없어요."})
    return users


def _tell(actor: ActorContext, kind: str, t: Ticket, recipients, *, include_actor=False) -> None:
    """담당자 지정(남이 정했을 때만)·이전(준 사람과 받은 사람 모두) 알림(A-223). 같은 일이 다시 생기면 다시 알린다."""
    from apps.notifications.services import notify

    for uid in dict.fromkeys(u for u in recipients if u):
        if include_actor or uid != actor.user_id:
            notify(uid, kind, t.id, target_type="ticket", dedup_key=f"{kind}:{t.id}:{uid}:{uuid.uuid4().hex}")


def _check_completion(t: Ticket, new_status: str, actor: ActorContext) -> None:
    """완료로 바꾸거나 완료를 푸는 것은 대표 담당자만(A-223). 대표가 없으면 먼저 정하라고 안내한다."""
    if (new_status == "DONE") == (t.status == "DONE"):
        return
    if t.assignee_id is None:
        raise ValidationFailedError(NEED_ASSIGNEE, fields={"assignee_id": NEED_ASSIGNEE})
    if t.assignee_id != actor.user_id:
        raise PermissionDeniedError("완료는 대표 담당자만 바꿀 수 있어요.")


def _description(value):
    from apps.notes.body import validate

    if value in (None, ""):
        return {}
    return validate(value)  # 보고서 본문과 같은 허용 노드(멘션 포함, FR-035)


def _check_dates(start, due) -> None:
    if start and due and due < start:
        raise ValidationFailedError(fields={"due_date": "마감일은 시작일보다 앞일 수 없어요."})


def _end_tree_rank(area_id) -> int:
    return (Ticket.objects.filter(work_area_id=area_id).aggregate(m=Max("tree_rank"))["m"] or 0) + RANK_STEP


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
    if sort == "tree":
        return lambda t: (t.project.code, t.work_area.rank, t.tree_rank, t.seq)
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
    manager = _is_manager(actor)
    return [_view(t, _can(t, actor, manager)) for t in present + [t for t in rows if key(t) is None]]


def get_ticket(actor: ActorContext, key: str) -> dict:
    authorize(actor, "tickets.read", SYSTEM)
    t = _by_key(key)
    return _view(t, _can(t, actor, _is_manager(actor)))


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
    area = area_of(data.get("work_area_id"))  # 티켓은 반드시 세부 업무 아래(A-222)
    project = area.project
    if data.get("project_id") and str(uuid_of(data["project_id"], "project_id")) != str(project.id):
        raise ValidationFailedError(fields={"work_area_id": "고른 프로젝트의 세부 업무가 아니에요."})
    _writable(project)
    title = _title(data.get("title"))
    priority = _choice(data.get("priority") or "NONE", PRIORITIES, "priority")
    assignee = _assignee(data.get("assignee_id"))
    co = [u for u in _co_assignees(data.get("co_assignee_ids")) if u.id != assignee.id]
    custom = merged_values(data.get("custom") or {}, {})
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
            work_area=area, tree_rank=_end_tree_rank(area.id), custom_values=custom,
        )
        t.co_assignees.set(co)
        append_event(actor, "ticket.created", _ref(t), meta, after_ref=f"{project.code}-{t.seq}")
        _tell(actor, "TICKET_ASSIGNED", t, [assignee.id, *(u.id for u in co)])
        if description:
            from apps.mentions.backlinks import post_backlinks

            post_backlinks(actor, "ticket", key_of(t), None, description, meta)
        return t.id, t.row_version

    payload = {k: str(data.get(k) or "") for k in ("work_area_id", "title", "priority", "assignee_id", "co_assignee_ids", "start_date", "due_date", "custom")}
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
    if "work_area_id" in changes:  # 한 번에 저장(A-226): 세부 업무도 같이 바꾸고 그 업무의 끝에 놓는다
        area = area_of(changes["work_area_id"])
        if area.project_id != t.project_id:
            raise ValidationFailedError(fields={"work_area_id": "같은 프로젝트의 세부 업무여야 해요."})
        clean["work_area"] = area
    if "title" in changes:
        clean["title"] = _title(changes["title"])
    if "status" in changes:
        clean["status"] = _choice(changes["status"], STATUSES, "status")
    if "priority" in changes:
        clean["priority"] = _choice(changes["priority"], PRIORITIES, "priority")
    if "assignee_id" in changes:
        clean["assignee"] = _assignee(changes["assignee_id"])
    if "co_assignee_ids" in changes:
        clean["co"] = _co_assignees(changes["co_assignee_ids"])
    for f in ("start_date", "due_date"):
        if f in changes:
            clean[f] = date_or_none(changes[f], f)
    if "description" in changes:
        clean["description_json"] = _description(changes["description"])

    def apply():
        locked = _locked(t, expected_version)
        can = _can(locked, actor, _is_manager(actor))
        old_primary = locked.assignee_id
        transfer = "assignee" in clean and clean["assignee"].id != old_primary
        if transfer and not can["transfer"]:
            raise PermissionDeniedError("담당자는 지금 대표 담당자나 관리자만 넘길 수 있어요.")
        co = clean.pop("co", None)
        if co is not None and not can["co_assignees"]:
            raise PermissionDeniedError("공동 담당자는 티켓을 만든 사람·대표 담당자·관리자만 바꿀 수 있어요.")
        _check_completion(locked, clean.get("status", locked.status), actor)
        _check_dates(clean.get("start_date", locked.start_date), clean.get("due_date", locked.due_date))
        if "custom" in changes:
            clean["custom_values"] = merged_values(changes["custom"], locked.custom_values)
        if clean.get("status", locked.status) != locked.status:
            locked.board_rank = _end_rank(locked.project_id, clean["status"], exclude=locked.id)
        if "work_area" in clean and clean["work_area"].id != locked.work_area_id:
            locked.tree_rank = _end_tree_rank(clean["work_area"].id)
        before = locked.description_json
        for k, v in clean.items():
            setattr(locked, k, v)
        locked.row_version += 1
        locked.save()
        primary = locked.assignee_id
        old_co = {u.id for u in locked.co_assignees.all()}
        new_co = {u.id for u in co} if co is not None else old_co
        new_co.discard(primary)
        if new_co != old_co:
            locked.co_assignees.set(new_co)
        append_event(actor, "ticket.updated", _ref(locked), meta, after_ref=",".join(sorted(changes)))
        if transfer and old_primary:
            _tell(actor, "TICKET_TRANSFERRED", locked, [old_primary, primary], include_actor=True)
        elif transfer:
            _tell(actor, "TICKET_ASSIGNED", locked, [primary])
        _tell(actor, "TICKET_ASSIGNED", locked, new_co - old_co)
        if "description_json" in clean:  # 티켓은 제출이 없어 설명을 저장할 때 백링크를 단다(D-90)
            from apps.mentions.backlinks import post_backlinks

            post_backlinks(actor, "ticket", key_of(locked), before, locked.description_json, meta)
        return locked.id, locked.row_version

    with transaction.atomic():
        return run_once(actor, "tickets.update", str(t.id), meta, {"c": changes, "v": expected_version}, apply)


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
        _check_completion(locked, status, actor)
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


def place_ticket(actor: ActorContext, key: str, work_area_id, before_key, expected_version: int, meta: CommandMeta) -> MutationResult:
    """트리 끌어다 놓기(A-223): 같은 프로젝트의 세부 업무 안에서 before_key 앞(없으면 끝)에 놓는다."""
    authorize(actor, "tickets.write", SYSTEM)
    t = _by_key(key)
    _writable(t.project)
    area = area_of(work_area_id)
    if area.project_id != t.project_id:
        raise ValidationFailedError(fields={"work_area_id": "같은 프로젝트의 세부 업무여야 해요."})
    before = _by_key(before_key) if before_key else None
    if before and (before.work_area_id != area.id or before.id == t.id):
        raise ValidationFailedError(fields={"before_key": "그 세부 업무의 다른 티켓이어야 해요."})

    def apply():
        locked = _locked(t, expected_version)
        rows = list(Ticket.objects.select_for_update().filter(work_area=area, deleted_at=None)
                    .exclude(id=t.id).order_by("tree_rank", "seq"))
        at = next((i for i, x in enumerate(rows) if before and x.id == before.id), len(rows))
        rows.insert(at, locked)
        for i, x in enumerate(rows, 1):
            if x.id != locked.id and x.tree_rank != i * RANK_STEP:
                Ticket.objects.filter(id=x.id).update(tree_rank=i * RANK_STEP)
        locked.work_area, locked.tree_rank = area, (at + 1) * RANK_STEP
        locked.row_version += 1
        locked.save()
        append_event(actor, "ticket.updated", _ref(locked), meta, after_ref=f"work_area:{area.id}")
        return locked.id, locked.row_version

    with transaction.atomic():
        return run_once(actor, "tickets.place", str(t.id), meta, {"a": str(area.id), "b": str(before_key or ""), "v": expected_version}, apply)


def delete_ticket(actor: ActorContext, key: str, meta: CommandMeta) -> None:
    t = _by_key(key)
    authorize(actor, "tickets.delete", _ref(t), owner_id=t.reporter_id)
    _writable(t.project)
    with transaction.atomic():
        if Ticket.objects.filter(id=t.id, deleted_at=None).update(deleted_at=timezone.now()):
            append_event(actor, "ticket.deleted", _ref(t), meta, before_ref=key_of(t))
