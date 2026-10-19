from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import ProtectedError

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import (
    authorize, grant_project_creator, revoke_scope, visible_project_ids,
)
from apps.catalog.numbering import has_numbers, validate_format
from apps.core.contracts import ActorContext, CommandMeta, MutationResult, ResourceRef
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.projects.contracts import LifecycleInput, ProjectInput
from apps.projects.models import Folder, Project, ProjectMembership

TRANSITIONS = {
    "ACTIVE": {"CLOSED", "ARCHIVED"},
    "CLOSED": {"ACTIVE", "ARCHIVED"},
    "ARCHIVED": {"ACTIVE", "CLOSED"},
}


def _ref(pid) -> ResourceRef:
    return ResourceRef("project", pid)


def _view(p: Project) -> dict:
    return {
        "id": str(p.id), "code": p.code, "name": p.name, "status": p.status, "is_common": p.is_common,
        "folder_id": str(p.folder_id) if p.folder_id else None, "row_version": p.row_version,
        "formulation_format": p.formulation_format,
    }


def _visible_qs(actor: ActorContext):
    all_, ids = visible_project_ids(actor)
    return Project.objects.all() if all_ else Project.objects.filter(id__in=ids)


def _locked(pid: UUID, expected_version: int) -> Project:
    p = Project.objects.select_for_update().filter(id=pid).first()
    if p is None:
        raise NotFoundError()
    if p.row_version != expected_version:
        raise StateConflictError()
    return p


def _folder(folder_id):
    if folder_id in (None, ""):
        return None
    try:
        return Folder.objects.get(id=UUID(str(folder_id)))
    except (ValueError, Folder.DoesNotExist):
        raise ValidationFailedError(fields={"folder_id": "폴더를 찾을 수 없습니다."})


# ---- 조회 ----

def list_projects(actor: ActorContext) -> list:
    return [_view(p) for p in _visible_qs(actor).order_by("-is_common", "code")]


def get_project(actor: ActorContext, pid: UUID) -> dict:
    p = _visible_qs(actor).filter(id=pid).first()
    if p is None:
        raise NotFoundError()  # 권한 없는 프로젝트는 존재 여부도 숨긴다
    return _view(p)


# ---- 프로젝트 ----

def create_project(actor: ActorContext, data: ProjectInput, meta: CommandMeta) -> UUID:
    authorize(actor, "projects.create", SYSTEM)
    code, name = (data.code or "").strip(), (data.name or "").strip()
    if not code or not name or len(code) > 50 or len(name) > 200:
        raise ValidationFailedError(fields={"code": "프로젝트 코드와 이름을 입력하세요."})
    fmt = validate_format(data.formulation_format) if data.formulation_format else None

    def apply():
        folder = _folder(data.folder_id)
        if Project.objects.filter(code__iexact=code).exists():
            raise ValidationFailedError(fields={"code": "이미 사용 중인 프로젝트 코드입니다."})
        try:
            with transaction.atomic():
                p = Project.objects.create(
                    code=code, name=name, folder=folder, created_by_id=actor.user_id, formulation_format=fmt
                )
        except IntegrityError:
            raise ValidationFailedError(fields={"code": "이미 사용 중인 프로젝트 코드입니다."})
        append_event(actor, "project.created", _ref(p.id), meta)
        grant_project_creator(actor, p.id, meta)
        return p.id, p.row_version

    payload = {"name": name, "folder_id": str(data.folder_id) if data.folder_id else None, "fmt": fmt}
    return run_once(actor, "projects.create", code.lower(), meta, payload, apply).resource_id


def update_project(actor: ActorContext, pid: UUID, changes: dict, expected_version: int, meta: CommandMeta) -> MutationResult:
    authorize(actor, "projects.manage", _ref(pid))
    unknown = set(changes) - {"name", "folder_id", "formulation_format"}
    if unknown:
        raise ValidationFailedError(fields={k: "변경할 수 없는 항목입니다." for k in unknown})

    def apply():
        p = _locked(pid, expected_version)
        if "name" in changes:
            name = str(changes["name"] or "").strip()
            if not name:
                raise ValidationFailedError(fields={"name": "이름을 입력하세요."})
            p.name = name
        if "folder_id" in changes:
            p.folder = _folder(changes["folder_id"])  # 폴더 이동은 ID·코드·권한을 바꾸지 않는다
        if "formulation_format" in changes:
            fmt = validate_format(changes["formulation_format"])
            if fmt != p.formulation_format and has_numbers(p):
                raise StateConflictError("배합번호를 발급한 뒤에는 형식을 바꿀 수 없습니다.")
            p.formulation_format = fmt
        p.row_version += 1
        p.save()
        append_event(actor, "project.updated", _ref(p.id), meta)
        return p.id, p.row_version

    return run_once(actor, "projects.update", str(pid), meta, {"changes": changes, "v": expected_version}, apply)


def change_project_state(actor: ActorContext, pid: UUID, data: LifecycleInput, meta: CommandMeta) -> MutationResult:
    authorize(actor, "projects.manage", _ref(pid))
    reason = (data.reason or "").strip()
    if not reason:
        raise ValidationFailedError(fields={"reason": "사유를 입력하세요."})
    if data.target_status not in TRANSITIONS:
        raise ValidationFailedError(fields={"target_status": "알 수 없는 상태입니다."})
    meta = CommandMeta(meta.request_id, meta.idempotency_key, reason)

    def apply():
        p = _locked(pid, data.expected_version)
        if p.is_common:
            raise StateConflictError("공통 업무 프로젝트는 종료·보관할 수 없습니다.")
        if data.target_status not in TRANSITIONS[p.status]:
            raise StateConflictError("현재 상태에서 바꿀 수 없는 상태입니다.")
        if data.target_status == "ARCHIVED":
            from apps.reviews.services import has_open_reviews

            if has_open_reviews(p.id):
                raise StateConflictError("미처리 제출본(열린 검토 요청)이 있어 보관할 수 없습니다.")
        before = p.status
        p.status = data.target_status
        p.row_version += 1
        p.save(update_fields=["status", "row_version"])
        append_event(actor, "project.lifecycle_changed", _ref(p.id), meta, before_ref=before, after_ref=p.status)
        return p.id, p.row_version

    payload = {"to": data.target_status, "v": data.expected_version, "reason": reason}
    return run_once(actor, "projects.lifecycle", str(pid), meta, payload, apply)


def delete_project(actor: ActorContext, pid: UUID, meta: CommandMeta) -> None:
    """기록·참조가 전혀 없는 프로젝트만 삭제. 기록 테이블의 PROTECT FK가 최종 방어선이다."""
    authorize(actor, "projects.manage", _ref(pid))
    p = Project.objects.filter(id=pid).first()
    if p is None:
        raise NotFoundError()
    if p.is_common:
        raise StateConflictError("공통 업무 프로젝트는 삭제할 수 없습니다.")
    try:
        with transaction.atomic():
            revoke_scope("PROJECT", pid)
            p.delete()
            append_event(actor, "project.deleted", _ref(pid), meta, before_ref=p.code)
    except ProtectedError:
        raise StateConflictError("기록이 있는 프로젝트는 삭제할 수 없습니다. 종료·보관을 사용하세요.")


# ---- 참여자 ----

def list_members(actor: ActorContext, pid: UUID) -> list:
    authorize(actor, "projects.members.manage", _ref(pid))
    return [str(u) for u in ProjectMembership.objects.filter(project_id=pid, active=True).values_list("user_id", flat=True)]


def replace_members(actor: ActorContext, pid: UUID, user_ids: list, expected_version: int, meta: CommandMeta) -> MutationResult:
    from apps.accounts.models import User

    authorize(actor, "projects.members.manage", _ref(pid))
    try:
        wanted = {UUID(str(u)) for u in user_ids}
    except (TypeError, ValueError):
        raise ValidationFailedError(fields={"user_ids": "사용자 ID 목록이 올바르지 않습니다."})

    def apply():
        p = _locked(pid, expected_version)
        found = set(User.objects.filter(id__in=wanted, is_active=True).values_list("id", flat=True))
        if found != wanted:
            raise ValidationFailedError(fields={"user_ids": "활성 사용자만 추가할 수 있습니다."})
        ProjectMembership.objects.filter(project=p).exclude(user_id__in=wanted).update(active=False)
        for uid in wanted:
            ProjectMembership.objects.update_or_create(project=p, user_id=uid, defaults={"active": True})
        p.row_version += 1
        p.save(update_fields=["row_version"])
        append_event(actor, "project.members_changed", _ref(p.id), meta, after_ref=f"members:{len(wanted)}")
        return p.id, p.row_version

    payload = {"users": sorted(map(str, wanted)), "v": expected_version}
    return run_once(actor, "projects.members", str(pid), meta, payload, apply)


# ---- 폴더 (프로젝트 생성 권한자가 관리) ----

def list_folders(actor: ActorContext) -> list:
    folders = {f.id: f for f in Folder.objects.all()}
    try:
        authorize(actor, "projects.create", SYSTEM)
        keep = set(folders)
    except PermissionDeniedError:
        # 볼 수 있는 프로젝트를 담은 폴더와 그 상위만 보인다(폴더 이름도 정보다)
        keep = set()
        for fid in _visible_qs(actor).exclude(folder=None).values_list("folder_id", flat=True):
            while fid and fid not in keep:
                keep.add(fid)
                fid = folders[fid].parent_id
    return [
        {"id": str(f.id), "name": f.name, "parent_id": str(f.parent_id) if f.parent_id else None, "display_order": f.display_order}
        for f in sorted(folders.values(), key=lambda f: (f.display_order, f.name)) if f.id in keep
    ]


def create_folder(actor: ActorContext, name: str, parent_id, meta: CommandMeta) -> UUID:
    authorize(actor, "projects.create", SYSTEM)
    name = (name or "").strip()
    if not name:
        raise ValidationFailedError(fields={"name": "폴더 이름을 입력하세요."})
    parent = _folder(parent_id)
    return run_once(
        actor, "folders.create", "-", meta, {"name": name, "parent": str(parent_id)},
        lambda: (Folder.objects.create(name=name, parent=parent).id, 0),
    ).resource_id


def update_folder(actor: ActorContext, folder_id: UUID, changes: dict, meta: CommandMeta) -> None:
    authorize(actor, "projects.create", SYSTEM)
    with transaction.atomic():
        f = Folder.objects.select_for_update().filter(id=folder_id).first()
        if f is None:
            raise NotFoundError()
        if "name" in changes:
            name = str(changes["name"] or "").strip()
            if not name:
                raise ValidationFailedError(fields={"name": "폴더 이름을 입력하세요."})
            f.name = name
        if "parent_id" in changes:
            parent = _folder(changes["parent_id"])
            node = parent
            while node is not None:  # 순환 금지
                if node.id == f.id:
                    raise ValidationFailedError(fields={"parent_id": "자기 자신이나 하위 폴더 아래로 옮길 수 없습니다."})
                node = node.parent
            f.parent = parent
        if "display_order" in changes:
            f.display_order = int(changes["display_order"])
        f.save()


def delete_folder(actor: ActorContext, folder_id: UUID, meta: CommandMeta) -> None:
    """폴더만 삭제하고 안의 프로젝트·하위 폴더는 상위 폴더로 옮긴다."""
    authorize(actor, "projects.create", SYSTEM)
    with transaction.atomic():
        f = Folder.objects.select_for_update().filter(id=folder_id).first()
        if f is None:
            raise NotFoundError()
        Project.objects.filter(folder=f).update(folder_id=f.parent_id)
        Folder.objects.filter(parent=f).update(parent_id=f.parent_id)
        f.delete()
