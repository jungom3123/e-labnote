"""노트 텍스트·이미지 복사 내용 (FR-025, A-21, D-20).

이미지·텍스트는 한 번에 노트 1~20개(T36), 서버가 권한을 검사해 만들고 노트마다 감사기록을 남긴다.
원본 첨부 파일 바이트·저장 위치는 넣지 않고 파일 이름만 적는다. 검토 전용(모바일) 세션은 URL 복사만 쓴다.
브라우저 복사·화면 캡처를 완전히 막지는 못한다(대량 유출 억제 장치).
"""
from apps.audit.services import append_event
from apps.authorization.mode_policy import enforce_session_mode
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import NotFoundError, ValidationFailedError
from apps.core.validation import get_or_404, uuid_of
from apps.notes.body import lines as body_lines
from apps.notes.models import Note, NoteRevision
from apps.notes.services import _readable_draft, list_attachments, snapshot_of
from apps.notes.submission import can_view_revision

FORMATS = {"TEXT", "IMAGE"}
MAX_NOTES = 20  # 설계 제안(이미지 한 장 분량·감사기록 수)


def _ref(snap, kind) -> str:
    if kind == "experiment" and "experiments" in snap:  # schema 2: 포함한 실험 전부
        return ", ".join(e["code"] for e in snap["experiments"]) or ("없음" if snap.get("no_experiments") else "미선택")
    state = snap.get(f"primary_{kind}_state")
    ref = snap.get(f"primary_{kind}")
    if state == "LINKED" and ref:
        return ref.get("code", "") + (f" v{ref['version_no']}" if "version_no" in ref else "")
    return "없음" if state == "NONE" else "미선택"


def _content(actor, note: Note, revision_id):
    if revision_id:
        rev = NoteRevision.objects.filter(id=revision_id, note=note).select_related("note").first()
        if rev is None or not can_view_revision(actor, rev):  # 다른 노트의 개정본도 404: 볼 수 없는 노트의 존재를 드러내지 않는다
            raise NotFoundError()
        return rev.snapshot_json, rev
    rev_id = note.latest_finalized_revision_id or note.latest_submitted_revision_id
    rev = NoteRevision.objects.filter(id=rev_id).select_related("note").first() if rev_id else None
    if rev and can_view_revision(actor, rev):
        return rev.snapshot_json, rev
    d = _readable_draft(actor, note.id).draft  # 제출 전 초안은 작성자(인계받은 담당자)만
    return {**snapshot_of(d), "attachments": list_attachments(note), "display_number": note.display_number}, None


def _one(actor, note: Note, fmt, revision_id, meta) -> dict:
    snap, rev = _content(actor, note, revision_id)

    title = f"{note.display_number}" + (f" v{rev.revision_no}" if rev else " (초안)") + f" · {snap.get('title', '')}"
    refs = f"실험번호: {_ref(snap, 'experiment')}" + ("" if "experiments" in snap else f" / 배합번호: {_ref(snap, 'formulation')}")
    out = [title, f"업무일: {snap.get('work_date', '')}", refs]
    for label, key in (("목적", "purpose"), ("결과", "result_summary"), ("해석", "interpretation")):
        if snap.get(key):
            out.append(f"{label}: {snap[key]}")
    body = [line for line in body_lines(snap.get("body_json")) if line]
    if body:
        out += ["본문:", *body]
    names = [a.get("filename", "") for a in snap.get("attachments", [])]
    if names:
        out.append("첨부(파일 이름만): " + ", ".join(names))
    link = f"#/notes/{note.id}" + (f"/revisions/{rev.id}" if rev else "")
    append_event(actor, "note.copied_out", ResourceRef("note", note.id), meta,
                 after_ref=f"{fmt}:" + (f"revision:{rev.id}" if rev else "draft"))
    return {"note_id": str(note.id), "revision_no": rev.revision_no if rev else None,
            "lines": out, "text": "\n".join(out), "link": link}


def clipboard_content(actor: ActorContext, data: dict, meta: CommandMeta) -> dict:
    enforce_session_mode(actor, "notes.clipboard")  # 모바일은 URL 복사만
    ids = data.get("note_ids")
    fmt = data.get("format")
    if fmt not in FORMATS:
        raise ValidationFailedError(fields={"format": "TEXT 또는 IMAGE"})
    if not isinstance(ids, list) or not 1 <= len(ids) <= MAX_NOTES:
        raise ValidationFailedError(fields={"note_ids": f"한 번에 1~{MAX_NOTES}개까지 복사할 수 있습니다."})
    ids = [uuid_of(i, "note_ids") for i in ids]  # 감사기록을 쓰기 전에 모든 ID를 검사·정규화한다(대소문자만 다른 중복도 같은 ID)
    if len(set(ids)) != len(ids):
        raise ValidationFailedError(fields={"note_ids": f"한 번에 1~{MAX_NOTES}개까지 복사할 수 있습니다(중복 불가)."})
    revision_id = data.get("revision_id")
    if revision_id and len(ids) > 1:
        raise ValidationFailedError(fields={"revision_id": "개정본 지정은 보고서 하나일 때만 됩니다."})
    revision_id = uuid_of(revision_id, "revision_id") if revision_id else None
    items, skipped = [], []
    for nid in ids:
        try:
            items.append(_one(actor, get_or_404(Note, nid, "note_ids"), fmt, revision_id, meta))
        except NotFoundError:  # 없거나 볼 수 없는 노트는 건너뛴다(노트마다 독립 처리)
            skipped.append(str(nid))
    if not items:
        raise NotFoundError()
    return {"format": fmt, "items": items, "skipped": skipped}
