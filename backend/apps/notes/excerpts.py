"""보고서의 포함한 실험·발췌 (T32, A-71·A-83·A-85 / 명세 docs/design/t32-report-page-spec.md 4.2).

발췌 = 본문 노드(제목·문단·표)를 지금 만들어 끼워 넣는 사본이다. 넣은 뒤에는 고칠 수 있는 평범한 본문이고(A-83),
출처는 본문 안 출처 줄 + `NoteExperiment.excerpts` 기록 + 감사기록으로 남는다. 새 본문 노드 종류는 없다.
"""
import datetime as dt
import json

from django.db import transaction
from django.utils import timezone

from apps.audit.services import append_event
from apps.catalog import experiments
from apps.core.contracts import ActorContext, CommandMeta, NoteDraftView, ResourceRef
from apps.core.errors import NotFoundError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import uuid_of
from apps.notes import body as body_doc
from apps.notes import services as s
from apps.notes.models import DraftAttachment, Note, NoteExperiment, NoteWorkingCopy
from apps.search.indexing import index_draft

PARTS = ("purpose", "method", "formulations", "results", "conclusion", "attachments")


# ---- 본문 블록 만들기(순수 함수) ----

def _para(text="") -> dict:
    return {"type": "paragraph", "content": [{"type": "text", "text": text}]} if text else {"type": "paragraph"}


def _table(header: list, rows: list) -> dict:
    def row(kind, cells):
        return {"type": "tableRow", "content": [{"type": kind, "content": [_para(c)]} for c in cells]}

    return {"type": "table", "content": [row("tableHeader", header), *[row("tableCell", r) for r in rows]]}


def full_code(view: dict) -> str:
    """약어를 품은 번호는 그대로, 약어 없는 옛 번호만 `약어 · 번호`(A-78)."""
    code, pc = view["code"], view["project_code"]
    return code if code.upper().startswith(f"{pc.upper()}-") else f"{pc} · {code}"


def _text_part(label: str, text: str) -> list:
    text = (text or "").strip()
    return [_para(label), *[_para(line) for line in text.splitlines()]] if text else []


def build_blocks(view: dict, parts, run_ids, at: dt.datetime, actor_name: str) -> list:
    """`get_experiment`가 돌려주는 보기에서 본문 블록을 만든다. 내용이 빈 부분은 조용히 건너뛴다."""
    code, parts = full_code(view), set(parts)
    picked = [r for r in view["runs"] if run_ids is None or r["id"] in set(map(str, run_ids))]
    rows_used = bool(parts & {"formulations", "results"}) and run_ids is not None
    nos = " (" + ", ".join("No.%d" % r["run_no"] for r in picked) + ")" if rows_used else ""
    out = [
        {"type": "heading", "attrs": {"level": 3}, "content": [{"type": "text", "text": f"{code} {view['title']}".strip()}]},
        _para(f"출처: 실험 {code}{nos} · 발췌 {at:%Y-%m-%d %H:%M} · {actor_name}"),
    ]
    if "purpose" in parts:
        out += _text_part("[목적]", view["purpose"])
    if "method" in parts:
        out += _text_part("[방법 및 조건]", view["method"])
    if "formulations" in parts and picked and view["slots"]:
        rows = [[f"{code}#{r['run_no']}", *[f"{c['code']} v{c['version_no']}" if c else "—" for c in
                                            (r["formulations"].get(sl["id"]) for sl in view["slots"])]] for r in picked]
        out += [_para("[배합]"), _table(["No.", *[sl["name"] or "배합" for sl in view["slots"]]], rows)]
    table = view["result_table"]
    if "results" in parts and picked and table["columns"]:
        head = ["No.", *[f"{c['name']} ({c['unit']})" if c["unit"] else c["name"] for c in table["columns"]]]
        rows = [[f"{code}#{r['run_no']}", *[table["cells"].get(r["id"], {}).get(c["item_id"], {}).get("value", "") for c in table["columns"]]]
                for r in picked]
        out += [_para("[결과]"), _table(head, rows)]
    if "conclusion" in parts:
        out += _text_part("[고찰 및 결론]", view["conclusion"])
    return out


# ---- 명령 ----

def _clean(data: dict, view: dict, doc_len: int):
    parts = data.get("parts")
    if not isinstance(parts, list) or not all(isinstance(p, str) for p in parts):
        raise ValidationFailedError(fields={"parts": "목록이어야 합니다."})
    if set(parts) - set(PARTS):
        raise ValidationFailedError(fields={"parts": "모르는 항목입니다."})
    if len(set(parts)) != len(parts):
        raise ValidationFailedError(fields={"parts": "같은 항목이 두 번 들어 있습니다."})
    run_ids = data.get("run_ids")
    if run_ids is not None:
        mine = {r["id"] for r in view["runs"]}
        if not isinstance(run_ids, list) or any(str(r) not in mine for r in run_ids):
            raise ValidationFailedError(fields={"run_ids": "이 실험의 행이 아닙니다."})
        run_ids = [str(r) for r in run_ids]
    at = data.get("insert_at")
    if parts and at is not None:  # 목록에만 넣기는 위치를 보지 않는다. 길이 초과는 끝으로 맞춘다(편집기 끝 빈 문단 때문에 하나 더 셀 수 있음)
        if not isinstance(at, int) or isinstance(at, bool) or at < 0:
            raise ValidationFailedError(fields={"insert_at": "본문 범위를 벗어났습니다."})
        at = min(at, doc_len)
    return parts, run_ids, at


def add_excerpt(actor: ActorContext, note_id, data: dict, meta: CommandMeta) -> NoteDraftView:
    """제출된 실험을 포함 목록에 넣고, 고른 부분을 본문 insert_at 자리에 사본으로 넣는다. 전부 하거나 전부 안 한다."""
    note = s._readable_draft(actor, note_id)
    expected = data.get("expected_draft_version")
    if not isinstance(expected, int) or isinstance(expected, bool):
        raise ValidationFailedError(fields={"expected_draft_version": "초안 버전이 필요합니다."})
    e = experiments.readable(actor, data.get("experiment_id"))  # 남의 초안·폐기·없음 → 404
    if e.status != "SUBMITTED":
        raise ValidationFailedError(fields={"experiment_id": "제출한 실험만 넣을 수 있습니다."})
    view = experiments.get_experiment(actor, e.id)
    d0 = NoteWorkingCopy.objects.get(note=note)
    parts, run_ids, insert_at = _clean(data, view, len(body_doc.to_doc(d0.body_json).get("content", [])))
    attachments = view["attachments"] if "attachments" in parts else []
    if any(a["scan_state"] != "CLEAN" for a in attachments):
        raise ValidationFailedError(fields={"attachments": "안전 검사를 통과하지 않은 첨부는 넣을 수 없습니다."})
    from apps.assets.services import readable_version

    versions = [readable_version(actor, a["asset_version_id"]) for a in attachments]
    now = timezone.now()
    blocks = build_blocks(view, parts, run_ids, timezone.localtime(now, s.SEOUL), _name(actor)) if parts else []
    used_rows = run_ids is not None and bool(set(parts) & {"formulations", "results"})
    run_nos = sorted(r["run_no"] for r in view["runs"] if r["id"] in run_ids) if used_rows else None

    def apply():
        locked = Note.objects.select_for_update().get(id=note.id)
        s._require_editable(actor, locked)  # 제출·폐기와의 경쟁을 잠금 안에서 다시 확인(재생은 run_once가 먼저 돌려준다)
        d = NoteWorkingCopy.objects.select_for_update().get(note=note)
        if d.row_version != expected:
            raise s.DraftVersionConflict(fields={"current_version": str(d.row_version)})
        if blocks:
            doc = body_doc.to_doc(d.body_json)
            content = list(doc.get("content", []))
            pos = len(content) if insert_at is None else insert_at
            doc = {**doc, "content": [*content[:pos], *blocks, *content[pos:]]}
            if len(json.dumps(doc, ensure_ascii=False).encode()) > s.MAX_BODY_BYTES:
                raise ValidationFailedError(fields={"body_json": "본문 형식·크기를 확인하세요."})
            d.body_json, d.body_schema_version = body_doc.validate(doc), body_doc.SCHEMA_VERSION
        d.no_experiments = False  # 실험을 넣으면 '실험 없음'은 자동으로 꺼진다
        link, _ = NoteExperiment.objects.get_or_create(note=note, experiment=e, defaults={"added_by_id": actor.user_id})
        link.excerpts = [*link.excerpts, {"at": now.isoformat(), "by": str(actor.user_id), "parts": parts, "run_nos": run_nos}]
        link.save(update_fields=["excerpts"])
        for av in versions:
            DraftAttachment.objects.get_or_create(note=note, asset_version=av, defaults={
                "caption": f"{view['code']} {next(a['caption'] for a in attachments if a['asset_version_id'] == str(av.id))}".strip()[:300],
                "added_by_id": actor.user_id})
        s._commit_version(actor, note, d, expected, meta)
        marks = ("#" + ",#".join(map(str, run_nos))) if run_nos else ""
        append_event(actor, "note.excerpted", ResourceRef("note", note.id), meta, after_ref=f"{e.code}{marks} {','.join(parts)}"[:200])
        return note.id, d.row_version

    payload = {"v": expected, "e": str(e.id), "p": sorted(parts), "r": sorted(run_ids) if run_ids is not None else None, "i": insert_at}
    run_once(actor, "notes.excerpt", str(note.id), meta, payload, apply)
    fresh = Note.objects.select_related("project").get(id=note.id)
    return s._view(fresh, fresh.draft)


def _name(actor) -> str:
    from apps.accounts.models import User

    return User.objects.get(id=actor.user_id).display_name


def remove_experiment(actor: ActorContext, note_id, experiment_id, meta: CommandMeta) -> None:
    """포함 목록에서만 뺀다. 본문에 넣은 글·붙인 첨부는 남는다. 초안 버전은 올리지 않는다."""
    note = s._readable_draft(actor, note_id)
    eid = uuid_of(experiment_id, "experiment_id")
    with transaction.atomic():
        s._require_editable(actor, Note.objects.select_for_update().get(id=note.id))  # 제출 스냅샷 뒤에는 빼지 못한다
        link = NoteExperiment.objects.filter(note=note, experiment_id=eid).select_related("experiment").first()
        if link is None:
            raise NotFoundError()
        NoteExperiment.objects.filter(id=link.id).delete()
        append_event(actor, "note.experiment_removed", ResourceRef("note", note.id), meta, after_ref=link.experiment.code)
        index_draft(note)
