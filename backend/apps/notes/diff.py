"""두 제출 개정본의 차이 (FR-013). 차이는 고정 스냅샷에서 계산하고 diff만으로 원문을 복원하지 않는다."""
import difflib

from apps.core.contracts import ActorContext
from apps.core.errors import NotFoundError, ValidationFailedError
from apps.notes.body import lines
from apps.notes.models import NoteRevision
from apps.notes.services import can_view_revision

FIELDS = ["title", "work_date", "purpose", "result_status", "result_summary", "interpretation", "formulation_description",
          "amendment_reason"]


def _ref_label(snap, kind) -> str:
    state = snap.get(f"primary_{kind}_state")
    ref = snap.get(f"primary_{kind}")
    if state == "LINKED" and ref:
        return f"{ref['code']}" + (f" v{ref['version_no']}" if "version_no" in ref else f" · {ref.get('title', '')}")
    if state == "NONE":
        return f"없음({snap.get(f'{kind}_none_reason')})"
    return "미선택"


def _exp_label(snap) -> str:
    if "experiments" in snap:
        return ", ".join(e["code"] for e in snap["experiments"]) or ("없음" if snap.get("no_experiments") else "미선택")
    ref = snap.get("primary_experiment")  # schema 1도 같은 비교 형식(번호 목록·없음·미선택)
    state = snap.get("primary_experiment_state")
    return ref["code"] if state == "LINKED" and ref else "없음" if state == "NONE" else "미선택"


def _lines(snap) -> list:
    return lines(snap.get("body_json"))


def body_ops(a: list, b: list) -> list:
    """줄 단위 차이. ndiff의 줄 안 글자 비교는 비슷한 줄이 많으면 수십 초·RecursionError라 쓰지 않는다."""
    out = []
    for tag, i1, i2, j1, j2 in difflib.SequenceMatcher(None, a, b).get_opcodes():
        if tag in ("replace", "delete"):
            out += [{"op": "removed", "text": t} for t in a[i1:i2]]
        if tag in ("replace", "insert"):
            out += [{"op": "added", "text": t} for t in b[j1:j2]]
    return out


def _visible(actor, revision_id) -> NoteRevision:
    rev = NoteRevision.objects.filter(id=revision_id).select_related("note").first()
    if rev is None or not can_view_revision(actor, rev):
        raise NotFoundError()
    return rev


def compare_revisions(actor: ActorContext, left_id, right_id) -> dict:
    left, right = _visible(actor, left_id), _visible(actor, right_id)
    if left.note_id != right.note_id:
        raise ValidationFailedError(fields={"to": "같은 보고서의 버전끼리만 비교할 수 있습니다."})
    a, b = left.snapshot_json, right.snapshot_json
    fields = [{"field": f, "before": a.get(f), "after": b.get(f)} for f in FIELDS if a.get(f) != b.get(f)]
    new = "experiments" in a or "experiments" in b  # schema 2: 포함한 실험 목록
    for kind in ("experiment", "formulation"):
        if new and kind == "formulation":
            continue  # 대표 배합은 schema 2에 없다 — 한쪽이라도 schema 2면 비교하지 않는다
        before, after = (_exp_label(a), _exp_label(b)) if kind == "experiment" and new else (_ref_label(a, kind), _ref_label(b, kind))
        if before != after:
            fields.append({"field": "experiments" if kind == "experiment" and new else f"primary_{kind}", "before": before, "after": after})
    body = body_ops(_lines(a), _lines(b))
    atts_a = {x["asset_version_id"]: x for x in a.get("attachments", [])}
    atts_b = {x["asset_version_id"]: x for x in b.get("attachments", [])}
    return {
        "note_id": str(left.note_id),
        "from": {"id": str(left.id), "revision_no": left.revision_no, "snapshot_hash": left.snapshot_hash},
        "to": {"id": str(right.id), "revision_no": right.revision_no, "snapshot_hash": right.snapshot_hash},
        "fields": fields,
        "body": body,
        "attachments": {
            "added": [atts_b[k] for k in atts_b if k not in atts_a],
            "removed": [atts_a[k] for k in atts_a if k not in atts_b],
        },
    }
