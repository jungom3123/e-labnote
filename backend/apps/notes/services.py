"""노트 초안 생성·조회·저장·폐기·인계 (FR-005~007). 한 노트의 변경은 원자적으로 처리한다."""
import datetime as dt
import json
from uuid import UUID
from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models.fields.json import KeyTextTransform
from django.db.models import Case, F, OuterRef, Q, Subquery, When
from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.policy import SYSTEM
from apps.authorization.services import authorize, has_role
from apps.core.contracts import ActorContext, CommandMeta, NoteDraftView, ResourceRef
from apps.core.errors import (
    DomainError, NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError,
)
from apps.core.idempotency import run_once
from apps.core.validation import date_or_none, get_or_404
from apps.notes import body as body_doc
from apps.notes.contracts import DraftCreateInput, DraftSaveResult, etag_of
from apps.notes.models import Note, NoteWorkingCopy, ReportCounter, ResponsibilityTransfer
from apps.search.indexing import index_draft
from apps.search.models import SearchDocument

SEOUL = ZoneInfo("Asia/Seoul")
RESULT_STATUSES = {"", "IN_PROGRESS", "WAITING", "DONE", "STOPPED"}
TEXT_FIELDS = {"title": 300, "purpose": 20000, "result_summary": 20000, "interpretation": 20000,
               "formulation_description": 20000}
EDITABLE = set(TEXT_FIELDS) | {"work_date", "result_status", "body_json", "no_experiments"}
LEGACY_KEYS = {"primary_experiment_state", "primary_experiment_id", "experiment_none_reason", "primary_formulation_state",
               "primary_formulation_version_id", "formulation_none_reason", "no_experiments"}  # 옛 체크포인트 복원 때 뺀다(명세 2.4)
MAX_BODY_BYTES = 1_000_000
DEFAULT_BODY = {"blocks": []}


class VersionPreconditionRequired(DomainError):
    status, code, message = 400, "VERSION_PRECONDITION_REQUIRED", "저장 기준 버전(If-Match)이 필요합니다."


class DraftEtagMismatch(DomainError):
    status, code, message = 412, "DRAFT_ETAG_MISMATCH", "다른 곳에서 먼저 저장되었습니다. 최신 내용을 불러온 뒤 다시 저장하세요."

    def __init__(self, current_version: int):
        super().__init__(fields={"current_version": str(current_version)})
        self.current_version = current_version


def today_seoul() -> dt.date:
    return dt.datetime.now(SEOUL).date()


def _project_ref(note_or_pid) -> ResourceRef:
    """notes.* 규칙은 대상을 보지 않는다(T35). 프로젝트 없는 새 보고서는 SYSTEM."""
    pid = note_or_pid.project_id if isinstance(note_or_pid, Note) else note_or_pid
    return ResourceRef("project", pid) if pid else SYSTEM


def report_name(title: str, revision_no: int) -> str:
    """표시용 이름 `제목_V{개정번호}`(A-51). 저장하는 값이 아니다."""
    return f"{(title or '').strip() or '(제목 없음)'}_V{revision_no}"


# ---- 권한 ----

def _can(actor, action, note: Note, owner_ids) -> bool:
    for owner in owner_ids:
        try:
            authorize(actor, action, _project_ref(note), owner_id=owner)
            return True
        except PermissionDeniedError:
            continue
    return False


def _readable_draft(actor, note_id) -> Note:
    """초안은 본인·인계 담당자(SELF) 또는 다른 사람 초안 열람(ANY) 권한이 있어야 보인다. 없으면 존재도 숨긴다."""
    note = Note.objects.filter(id=note_id).select_related("project").first()
    if note is None or not _can(actor, "notes.draft.read", note, (note.responsible_user_id, note.author_user_id)):
        raise NotFoundError()
    return note


def can_view_note(actor, note: Note) -> bool:
    """제출본 열람은 로그인 사용자 모두(notes.read); 비활성 사용자는 초안 열람도 없다."""
    return _can(actor, "notes.read", note, (None,))


def _require_editable(actor, note: Note) -> None:
    if not _can(actor, "notes.edit", note, (note.responsible_user_id,)):
        raise PermissionDeniedError()
    if note.lifecycle_state != "ACTIVE" or note.workflow_state != "DRAFT":
        raise StateConflictError("작성 중인 초안만 수정할 수 있습니다.")
    if note.project_id and note.project.status != "ACTIVE":  # 옛 노트만(이전 규칙 유지)
        raise StateConflictError("진행 중인 프로젝트에서만 수정할 수 있습니다.")


# ---- 표현 ----

def _included_experiments(note: Note) -> list:
    return [
        {"id": str(l.experiment_id), "code": l.experiment.code, "title": l.experiment.title, "project_code": l.experiment.project.code,
         "excerpts": [{"at": x["at"], "parts": x["parts"], "run_nos": x["run_nos"]} for x in l.excerpts]}
        for l in note.experiment_links.select_related("experiment__project").order_by("added_at")
    ]


def _revision_no(revision_id):
    from apps.notes.models import NoteRevision

    return NoteRevision.objects.filter(id=revision_id).values_list("revision_no", flat=True).first() if revision_id else None


def _draft_dict(note: Note, d: NoteWorkingCopy) -> dict:
    included = _included_experiments(note)
    last = _revision_no(note.latest_submitted_revision_id) or 0
    fv = d.primary_formulation_version  # 옛 초안의 대표 배합(읽기 전용)
    return {
        "note_id": str(note.id), "display_number": note.display_number, "name": report_name(d.title, last + 1),
        "project_id": str(note.project_id) if note.project_id else None,
        "project_code": note.project.code if note.project_id else None, "project_name": note.project.name if note.project_id else None,
        "experiments_state": "INCLUDED" if included else "NONE" if d.no_experiments else "UNSET",
        "no_experiments": d.no_experiments, "experiments": included,
        "legacy_formulation": {"code": fv.formulation.code, "version_no": fv.version_no} if fv else None,
        "workflow_state": note.workflow_state, "lifecycle_state": note.lifecycle_state,
        "draft_version": d.row_version, "title": d.title, "work_date": d.work_date.isoformat(),
        "purpose": d.purpose, "result_summary": d.result_summary, "result_status": d.result_status,
        "interpretation": d.interpretation, "formulation_description": d.formulation_description,
        "body_json": body_doc.to_doc(d.body_json), "body_schema_version": body_doc.SCHEMA_VERSION,
        "template_version_id": str(d.template_version_id) if d.template_version_id else None,
        "amendment_reason": d.amendment_reason,
        "author_user_id": str(note.author_user_id), "responsible_user_id": str(note.responsible_user_id),
        "base_revision_id": str(d.base_revision_id) if d.base_revision_id else None,
        "copied_from_note_id": str(note.copied_from_id) if note.copied_from_id else None, "copy_mode": note.copy_mode,
        "latest_finalized_revision_id": str(note.latest_finalized_revision_id) if note.latest_finalized_revision_id else None,
        "latest_submitted_revision_no": _revision_no(note.latest_submitted_revision_id),
        "latest_finalized_revision_no": _revision_no(note.latest_finalized_revision_id),
        "attachments": list_attachments(note),
    }


def list_attachments(note: Note) -> list:
    return [
        {"id": str(a.id), "asset_version_id": str(a.asset_version_id), "asset_id": str(a.asset_version.asset_id),
         "filename": a.asset_version.original_filename, "sha256": a.asset_version.sha256,
         "byte_size": a.asset_version.byte_size, "caption": a.caption, "scan_state": a.asset_version.scan.state}
        for a in note.attachments.select_related("asset_version__scan").order_by("added_at")
    ]


def _view(note: Note, d: NoteWorkingCopy) -> NoteDraftView:
    return NoteDraftView(note.id, d.row_version, etag_of(note.id, d.row_version), _draft_dict(note, d))


# ---- 생성 ----

def create_note(actor: ActorContext, data: DraftCreateInput, meta: CommandMeta) -> NoteDraftView:
    """프로젝트 없이 보고서 초안을 만든다. 번호 `이니셜-yymmdd-n`은 만든 날(서버, 서울) 기준(A-84)."""
    from apps.accounts.models import User

    authorize(actor, "notes.create", SYSTEM)
    body, template_version_id = DEFAULT_BODY, None
    if data.template_version_id:
        from apps.templates.services import version_for_new_note

        tv = version_for_new_note(actor, data.template_version_id)
        body, template_version_id = tv["initial_body"], tv["id"]
    work_date = data.work_date or today_seoul()

    def apply():
        initials = User.objects.filter(id=actor.user_id).values_list("initials", flat=True).first() or ""
        if not initials:
            raise ValidationFailedError(fields={"initials": "이니셜이 없어 보고서 번호를 만들 수 없습니다. Manager에게 이니셜 지정을 요청하세요."})
        day = today_seoul()
        counter, _ = ReportCounter.objects.select_for_update().get_or_create(initials=initials, day=day)
        while True:  # 옛 노트와 우연히 같은 글자면 빈 번호까지 올린다. 최종 보장은 UNIQUE
            counter.last_seq += 1
            number = f"{initials}-{day:%y%m%d}-{counter.last_seq}"
            if not Note.objects.filter(display_number=number).exists():
                break
        counter.save(update_fields=["last_seq"])
        note = Note.objects.create(
            project=None, seq=counter.last_seq, display_number=number,
            author_user_id=actor.user_id, responsible_user_id=actor.user_id,
        )
        NoteWorkingCopy.objects.create(
            note=note, work_date=work_date, body_json=body_doc.to_doc(body), body_schema_version=body_doc.SCHEMA_VERSION,
            template_version_id=template_version_id, updated_by_id=actor.user_id,
        )
        append_event(actor, "note.created", ResourceRef("note", note.id), meta, after_ref=number)
        index_draft(note)
        return note.id, 0

    payload = {"date": work_date.isoformat(), "template": str(template_version_id)}
    r = run_once(actor, "notes.create", "-", meta, payload, apply)
    note = Note.objects.select_related("project").get(id=r.resource_id)
    return _view(note, note.draft)


# ---- 조회 ----

def get_draft(actor: ActorContext, note_id) -> dict:
    note = _readable_draft(actor, note_id)
    return _draft_dict(note, note.draft)


def get_draft_view(actor: ActorContext, note_id) -> NoteDraftView:
    note = _readable_draft(actor, note_id)
    return _view(note, note.draft)


def get_note(actor: ActorContext, note_id) -> dict:
    note = _readable_draft(actor, note_id)
    allowed = []
    if _can(actor, "notes.edit", note, (note.responsible_user_id,)) and note.workflow_state == "DRAFT" and note.lifecycle_state == "ACTIVE":
        allowed += ["edit", "discard"]
    if _can(actor, "notes.submit", note, (note.responsible_user_id,)) and note.workflow_state == "DRAFT":
        allowed.append("submit")
    return {
        "id": str(note.id), "display_number": note.display_number, "project_id": str(note.project_id) if note.project_id else None,
        "workflow_state": note.workflow_state, "lifecycle_state": note.lifecycle_state,
        "latest_submitted_revision_id": str(note.latest_submitted_revision_id) if note.latest_submitted_revision_id else None,
        "latest_finalized_revision_id": str(note.latest_finalized_revision_id) if note.latest_finalized_revision_id else None,
        "author_user_id": str(note.author_user_id), "responsible_user_id": str(note.responsible_user_id),
        "created_at": note.created_at.isoformat(), "allowed_actions": allowed,
    }


MAX_REPORTS = 200  # shortcut: 200건 고정, 넘으면 페이지 나누기


def _day_bound(value, field):
    try:
        return dt.datetime.combine(dt.date.fromisoformat(str(value)), dt.time.min, tzinfo=SEOUL)
    except (ValueError, OverflowError):
        raise ValidationFailedError(fields={field: "날짜 형식을 확인하세요."})


def list_reports(actor: ActorContext, params: dict) -> list:
    """보고서 목록(A-86): 제출 개정본이 있는 노트(로그인 전원) + 내가 담당·작성한 노트. 남의 작업 초안 내용은 싣지 않는다.

    찾는 조건은 제목·번호·본문(q), 작성자, 만든 날뿐이다(프로젝트 필터 없음)."""
    from apps.notes.models import NoteRevision
    from apps.search.services import visible_documents

    authorize(actor, "notes.read", SYSTEM)
    scope = params.get("scope") or "all"
    if scope not in ("all", "mine"):
        raise ValidationFailedError(fields={"scope": "all 또는 mine"})
    mine_q = Q(responsible_user_id=actor.user_id) | Q(author_user_id=actor.user_id)
    qs = Note.objects.exclude(lifecycle_state="VOID").filter(mine_q if scope == "mine" else mine_q | Q(latest_submitted_revision_id__isnull=False))
    if params.get("author_id"):
        try:
            qs = qs.filter(author_user_id=UUID(str(params["author_id"])))
        except ValueError:
            raise ValidationFailedError(fields={"author_id": "ID 형식이 올바르지 않습니다."})
    if params.get("date_from"):
        qs = qs.filter(created_at__gte=_day_bound(params["date_from"], "date_from"))
    if params.get("date_to"):
        try:
            qs = qs.filter(created_at__lt=_day_bound(params["date_to"], "date_to") + dt.timedelta(days=1))
        except OverflowError:
            raise ValidationFailedError(fields={"date_to": "날짜 형식을 확인하세요."})
    q = (params.get("q") or "").strip()
    if len(q) > 200:  # 검색과 같은 한도
        raise ValidationFailedError(fields={"q": "검색어가 너무 깁니다."})
    if q:  # 본문은 새 색인 없이 기존 검색 색인의 가시성 규칙(남의 초안 제외)을 그대로 지난다
        hits = visible_documents(actor).filter(kind__in=["NOTE", "DRAFT"], is_latest=True).filter(
            Q(display_number__icontains=q) | Q(title__icontains=q) | Q(body_text__icontains=q) | Q(codes__icontains=q))
        qs = qs.filter(id__in=hits.values("note_id"))
    latest = Subquery(NoteRevision.objects.filter(id=OuterRef("latest_submitted_revision_id")).values("submitted_at")[:1])
    big = ("body_json", "purpose", "result_summary", "interpretation", "formulation_description", "amendment_reason")
    qs = qs.select_related("draft", "author_user").defer(*[f"draft__{f}" for f in big]).annotate(
        sort_at=Case(When(mine_q, then=F("draft__updated_at")), default=latest)).order_by("-sort_at", "-created_at")[:MAX_REPORTS]
    rows = list(qs)
    revs = {r["id"]: r for r in NoteRevision.objects.filter(
        id__in=[n.latest_submitted_revision_id for n in rows if n.latest_submitted_revision_id]
    ).annotate(title=KeyTextTransform("title", "snapshot_json")).values("id", "revision_no", "submitted_at", "title")}  # 스냅샷 전체는 읽지 않는다
    out = []
    for n in rows:
        mine = actor.user_id in (n.author_user_id, n.responsible_user_id)
        rev = revs.get(n.latest_submitted_revision_id)
        if mine and n.workflow_state == "DRAFT":  # 내가 작성 중이면 작업 초안 제목(다음 개정번호)
            title, name = n.draft.title, report_name(n.draft.title, (rev["revision_no"] if rev else 0) + 1)
        else:
            title = (rev["title"] or "") if rev else ""
            name = report_name(title, rev["revision_no"] if rev else 1)
        out.append({
            "note_id": str(n.id), "display_number": n.display_number, "name": name, "title": title,
            "workflow_state": n.workflow_state, "revision_no": rev["revision_no"] if rev else None,
            "has_my_draft": actor.user_id == n.responsible_user_id,  # 지금 고칠 수 있는 사람(인계 뒤 원 작성자는 아님)
            "author": {"id": str(n.author_user_id), "display_name": n.author_user.display_name},
            "created_date": timezone.localtime(n.created_at, SEOUL).date().isoformat(),
            "updated_at": (n.draft.updated_at if mine else rev["submitted_at"] if rev else n.created_at).isoformat(),
        })
    return out


# ---- 저장 ----

def _text(changes, field, limit):
    v = changes[field]
    if not isinstance(v, str) or len(v) > limit:
        raise ValidationFailedError(fields={field: f"{limit}자 이내 문자열이어야 합니다."})
    return v


def _apply_changes(actor, note: Note, d: NoteWorkingCopy, changes: dict) -> list:
    unknown = set(changes) - EDITABLE
    if unknown:
        raise ValidationFailedError(fields={k: "수정할 수 없는 항목입니다." for k in sorted(unknown)})
    warnings = []
    for field, limit in TEXT_FIELDS.items():
        if field in changes:
            setattr(d, field, _text(changes, field, limit))
    if "work_date" in changes:
        wd = date_or_none(changes["work_date"], "work_date")
        if wd is None:
            raise ValidationFailedError(fields={"work_date": "업무일을 입력하세요."})
        if wd > today_seoul():
            warnings.append("FUTURE_WORK_DATE")
        d.work_date = wd
    if "result_status" in changes:
        if changes["result_status"] not in RESULT_STATUSES:
            raise ValidationFailedError(fields={"result_status": "결과 상태를 확인하세요."})
        d.result_status = changes["result_status"]
    if "body_json" in changes:
        body = changes["body_json"]
        if not isinstance(body, dict) or len(json.dumps(body, ensure_ascii=False).encode()) > MAX_BODY_BYTES:
            raise ValidationFailedError(fields={"body_json": "본문 형식·크기를 확인하세요."})
        d.body_json, d.body_schema_version = body_doc.validate(body), body_doc.SCHEMA_VERSION

    if "no_experiments" in changes:
        flag = changes["no_experiments"]
        if not isinstance(flag, bool):
            raise ValidationFailedError(fields={"no_experiments": "true 또는 false여야 합니다."})
        if flag and note.experiment_links.exists():
            raise ValidationFailedError(fields={"no_experiments": "포함한 실험을 먼저 빼세요."})
        d.no_experiments = flag
    return warnings


def parse_if_match(note_id, if_match):
    if not if_match:
        raise VersionPreconditionRequired()
    prefix = f'"draft-{note_id}-'
    value = if_match.strip()
    if not (value.startswith(prefix) and value.endswith('"')):
        raise DraftEtagMismatch(-1)
    try:
        return int(value[len(prefix):-1])
    except ValueError:
        raise DraftEtagMismatch(-1)


def save_draft(actor: ActorContext, note_id, changes: dict, if_match, meta: CommandMeta) -> DraftSaveResult:
    """If-Match 버전이 현재 초안과 같을 때만 저장한다(조용한 덮어쓰기 없음)."""
    if not isinstance(changes, dict):
        raise ValidationFailedError(fields={"body": "객체여야 합니다."})
    note = _readable_draft(actor, note_id)
    expected = parse_if_match(note.id, if_match)
    _require_editable(actor, note)
    warnings = []

    def apply():
        d = NoteWorkingCopy.objects.select_for_update().get(note=note)
        if d.row_version != expected:
            raise DraftEtagMismatch(d.row_version)
        before = snapshot_of(d)
        warnings.extend(_apply_changes(actor, note, d, changes))
        if snapshot_of(d) == before:
            return note.id, d.row_version  # 바뀐 것이 없으면 버전·체크포인트를 늘리지 않는다
        _commit_version(actor, note, d, expected, meta)
        return note.id, d.row_version

    r = run_once(actor, "notes.save_draft", str(note.id), meta, {"if": expected, "c": changes}, apply)
    fresh = Note.objects.select_related("project").get(id=note.id)
    v = _view(fresh, fresh.draft)
    return DraftSaveResult(v.note_id, r.version, etag_of(note.id, r.version), v.content, r.replayed, tuple(warnings))


def snapshot_of(d: NoteWorkingCopy) -> dict:
    """체크포인트·복원용 전체 작업 스냅샷. 키는 save_draft의 허용 필드와 같다."""
    return {
        **{f: getattr(d, f) for f in TEXT_FIELDS}, "work_date": d.work_date.isoformat(), "result_status": d.result_status,
        "body_json": d.body_json, "no_experiments": d.no_experiments,
    }


def _commit_version(actor, note, d: NoteWorkingCopy, expected: int, meta: CommandMeta, restored_from=None) -> None:
    """비교 후 갱신(row_version이 그대로일 때만). 초안·체크포인트·감사기록을 같은 트랜잭션에 쓴다."""
    from apps.core.idempotency import payload_hash
    from apps.notes.models import DraftCheckpoint

    d.row_version = expected + 1
    d.updated_by_id = actor.user_id
    fields = {f.attname: getattr(d, f.attname) for f in NoteWorkingCopy._meta.concrete_fields if not f.primary_key}
    fields.pop("updated_at")
    if NoteWorkingCopy.objects.filter(pk=d.pk, row_version=expected).update(**fields, updated_at=timezone.now()) != 1:
        raise DraftEtagMismatch(NoteWorkingCopy.objects.get(pk=d.pk).row_version)
    snap = snapshot_of(d)
    DraftCheckpoint.objects.create(
        note=note, working_copy_version=d.row_version, snapshot_json=snap, snapshot_hash=payload_hash(snap),
        actor_id=actor.user_id, request_key=meta.idempotency_key, restored_from=restored_from,
    )
    action = "note.checkpoint_restored" if restored_from else "note.draft_saved"
    append_event(actor, action, ResourceRef("note", note.id), meta, after_ref=f"draft:{d.row_version}")
    index_draft(note)


class DraftVersionConflict(DomainError):
    status, code, message = 409, "DRAFT_VERSION_CONFLICT", "초안이 그 사이 바뀌었습니다. 최신 내용을 확인하세요."


def list_checkpoints(actor: ActorContext, note_id) -> list:
    note = _readable_draft(actor, note_id)
    return [
        {"id": str(c.id), "version": c.working_copy_version, "saved_at": c.saved_at.isoformat(), "actor_id": str(c.actor_id),
         "restored_from": str(c.restored_from_id) if c.restored_from_id else None, "title": c.snapshot_json.get("title", "")}
        for c in note.checkpoints.order_by("-working_copy_version")
    ]


def restore_checkpoint(actor: ActorContext, note_id, checkpoint_id, expected_version: int, meta: CommandMeta) -> NoteDraftView:
    """과거 체크포인트 내용을 새 작업 초안 버전으로 만든다. 현재 내용은 그 이전 체크포인트로 남는다."""
    from apps.notes.models import DraftCheckpoint

    note = _readable_draft(actor, note_id)
    _require_editable(actor, note)
    cp = DraftCheckpoint.objects.filter(id=checkpoint_id, note=note).first()
    if cp is None:
        raise NotFoundError()

    def apply():
        d = NoteWorkingCopy.objects.select_for_update().get(note=note)
        if d.row_version != expected_version:
            raise DraftVersionConflict(fields={"current_version": str(d.row_version)})
        # 옛 대표 실험·배합 키와 포함 목록 상태는 되돌리지 않는다(체크포인트는 본문·텍스트만 복원)
        _apply_changes(actor, note, d, {k: v for k, v in cp.snapshot_json.items() if k not in LEGACY_KEYS})
        _commit_version(actor, note, d, expected_version, meta, restored_from=cp)
        return note.id, d.row_version

    run_once(actor, "notes.restore_checkpoint", str(note.id), meta, {"cp": str(cp.id), "v": expected_version}, apply)
    fresh = Note.objects.select_related("project").get(id=note.id)
    return _view(fresh, fresh.draft)


# ---- 폐기·인계 ----

def discard_draft(actor: ActorContext, note_id, meta: CommandMeta) -> None:
    """초안 폐기 표시(VOID). 기록은 지우지 않는다. 한 번도 제출하지 않은 본인 초안은 수정 권한으로, 그 밖은 notes.archive로."""
    if not (meta.reason or "").strip():
        raise ValidationFailedError(fields={"reason": "폐기 사유를 입력하세요."})
    note = _readable_draft(actor, note_id)
    own_unsubmitted = note.latest_submitted_revision_id is None and _can(actor, "notes.edit", note, (note.responsible_user_id,))
    if not own_unsubmitted:
        authorize(actor, "notes.archive", _project_ref(note))
    with transaction.atomic():
        locked = Note.objects.select_for_update().get(id=note.id)
        if locked.lifecycle_state != "ACTIVE" or locked.workflow_state != "DRAFT":
            raise StateConflictError("작성 중인 초안만 폐기할 수 있습니다.")
        locked.lifecycle_state = "VOID"
        locked.save(update_fields=["lifecycle_state"])
        append_event(actor, "note.voided", ResourceRef("note", note.id), meta)
        index_draft(locked)


def list_handover(actor: ActorContext, project_id) -> dict:
    """담당 인계 화면(AT-051). 관리자에게 작성 중 노트의 번호·작성자·담당자만 보여준다 — 초안 내용은 없다(A-29).
    project_id가 None이면 프로젝트 없는 보고서(T32)."""
    from apps.accounts.models import User
    from apps.authorization.models import PermissionGrant

    authorize(actor, "notes.transfer", _project_ref(project_id))

    def person(u):
        return {"id": str(u.id), "display_name": u.display_name, "is_active": u.is_active}

    qs = Note.objects.filter(project_id=project_id, lifecycle_state="ACTIVE", workflow_state__in=["DRAFT", "RETURNED"]) \
        .select_related("author_user", "responsible_user").order_by("display_number")
    author_ids = PermissionGrant.objects.filter(action="role.author", scope_type="SYSTEM").values("user_id")
    candidates = User.objects.filter(is_active=True, id__in=author_ids).order_by("display_name")
    return {
        "notes": [{"note_id": str(n.id), "display_number": n.display_number, "workflow_state": n.workflow_state,
                   "author": person(n.author_user), "responsible": person(n.responsible_user)} for n in qs],
        "candidates": [person(u) for u in candidates],
    }


def transfer_responsibility(actor: ActorContext, note_id, to_user_id, meta: CommandMeta) -> None:
    from apps.accounts.models import User

    if not (meta.reason or "").strip():
        raise ValidationFailedError(fields={"reason": "인계 사유를 입력하세요."})
    note = get_or_404(Note, note_id, "note_id")
    authorize(actor, "notes.transfer", _project_ref(note))
    if note.lifecycle_state != "ACTIVE" or note.workflow_state not in ("DRAFT", "RETURNED"):
        raise StateConflictError("작성 중이거나 반려된 노트만 인계할 수 있습니다.")
    to_user = User.objects.filter(id=to_user_id, is_active=True).first()
    if to_user is None:
        raise ValidationFailedError(fields={"to_user_id": "활성 사용자에게만 인계할 수 있습니다."})
    if not has_role(to_user.id, "role.author"):
        raise ValidationFailedError(fields={"to_user_id": "Author에게만 인계할 수 있습니다."})
    with transaction.atomic():
        locked = Note.objects.select_for_update().get(id=note.id)
        ResponsibilityTransfer.objects.create(
            object_type="note", object_id=note.id, from_user_id=locked.responsible_user_id, to_user=to_user,
            reason=meta.reason, actor_id=actor.user_id,
        )
        locked.responsible_user = to_user
        locked.save(update_fields=["responsible_user"])
        append_event(actor, "note.responsibility_transferred", ResourceRef("note", note.id), meta, after_ref=f"to:{to_user.id}")
        SearchDocument.objects.filter(note_id=note.id).update(responsible_id=to_user.id)


# 제출·검토 흐름 (submission.py) — 기존 호출부가 notes.services 하나만 보도록 다시 내보낸다
from apps.notes.submission import (  # noqa: E402,F401
    add_attachment, can_view_revision, get_revision, list_reviewers, list_revisions, remove_attachment,
    resume_returned, start_amendment, submit_note,
)
