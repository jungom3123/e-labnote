"""실험 기록 (T30, A-50·A-63·A-69·D-36 / 명세 docs/design/t30-experiment-page-spec.md).

초안(DRAFT)은 만든 사람만(남에게는 404), 제출(SUBMITTED) 뒤에는 로그인 전원이 본다. 제출은 공개 전환일 뿐 잠그지 않는다(O-31).
폐기(VOID)한 초안은 기록을 남기되 누구에게도 보이지 않는다(O-34). 새 조회는 `visible()` 하나만 쓴다.
"""
import hashlib
import re
import secrets
import unicodedata
from collections import namedtuple
from uuid import UUID

from django.db.models import F, Max, Q
from django.utils import timezone

from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.catalog.models import (
    ExecutionFormulation, ExecutionRecord, Experiment, ExperimentAttachment, Formulation, FormulationTable,
    FormulationVersion, MeasurementResult, Sample, code_key,
)
from apps.catalog.services import _project_read, _project_write
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import NotFoundError, PermissionDeniedError, StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import date_or_none, text, uuid_of
from apps.projects.models import Project

MAX_TEXT = 20000
FIELDS = ("title", "purpose", "method", "conclusion")
MAX_SLOTS, MAX_SLOT_NAME, MAX_ENTRIES, MAX_RANGE = 6, 50, 100, 50


# ---- 가시성·권한 ----

def visible(actor: ActorContext):
    """내가 볼 수 있는 실험 = 제출됨 또는 내가 만든 초안. 폐기(VOID)는 제외."""
    return Experiment.objects.filter(Q(status="SUBMITTED") | Q(status="DRAFT", created_by_id=actor.user_id))


def readable(actor: ActorContext, experiment_id, void_ok=False) -> Experiment:
    e = Experiment.objects.select_related("project").filter(id=uuid_of(experiment_id, "experiment_id")).first()
    if e is None or (e.status == "VOID" and not void_ok):
        raise NotFoundError()
    if e.status != "SUBMITTED":  # 초안·폐기본은 만든 사람만
        try:
            authorize(actor, "notes.draft.read", ResourceRef("project", e.project_id), owner_id=e.created_by_id)
        except PermissionDeniedError:
            raise NotFoundError()  # 존재를 숨긴다
    else:
        authorize(actor, "notes.read", ResourceRef("project", e.project_id))
    return e


def writable(actor: ActorContext, experiment_id, void_ok=False) -> Experiment:
    e = readable(actor, experiment_id, void_ok)
    authorize(actor, "catalog.manage", ResourceRef("project", e.project_id), owner_id=e.created_by_id)
    if e.project.status != "ACTIVE":
        raise StateConflictError("진행 중인 프로젝트에서만 수정할 수 있어요.")
    return e


def _lock(e: Experiment, expected: int) -> Experiment:
    locked = Experiment.objects.select_for_update().get(id=e.id)
    if locked.row_version != expected:
        raise StateConflictError()
    return locked


def _bump(locked: Experiment) -> int:
    locked.row_version += 1
    locked.save(update_fields=["row_version", "run_seq"])
    return locked.row_version


def _ev(actor, action, e, meta, before="", after=""):
    append_event(actor, action, ResourceRef("experiment", e.id), meta, before_ref=before[:200], after_ref=after[:200])


def _clip(parts: list, sep: str = ",") -> str:
    out, n = sep.join(parts), 0
    while len(out) > 200 and n < len(parts) - 1:
        n += 1
        out = sep.join(parts[:-n]) + f"…+{n}"
    return out


# ---- 번호 (A-63) ----

def next_experiment_code(project: Project, work_date) -> str:
    """Project 행 잠금 안에서 부른다. `-1`은 발급하지 않고, 빈 번호를 메우지 않고 최댓값 + 1.

    번호는 `약어-T yymmdd`(A-78). 약어 없는 옛 `T260401`도 같은 날 쓴 번호로 센다."""
    day = f"T{work_date:%y%m%d}"
    pat = rf"(?:{re.escape(code_key(project.code))}-)?{day}(?:-(\d+))?"
    ns = [int(m[1] or 1) for c in Experiment.objects.filter(project=project).values_list("code", flat=True)
          if (m := re.fullmatch(pat, code_key(c), re.IGNORECASE))]
    base = f"{project.code}-{day}"
    return base if not ns else f"{base}-{max(ns) + 1}"


def _today():
    from apps.notes.services import today_seoul

    return today_seoul()


# ---- 보기 ----

def _view(e: Experiment) -> dict:
    from apps.accounts.models import User
    from apps.catalog.results import result_table

    runs = list(e.executions.order_by("run_no"))
    links = list(ExecutionFormulation.objects.filter(execution__experiment=e).select_related("formulation_version__formulation__table"))
    latest = dict(FormulationVersion.objects.filter(formulation_id__in={l.formulation_version.formulation_id for l in links})
                  .values_list("formulation_id").annotate(m=Max("version_no")))
    by = {(l.execution_id, l.slot_id): l for l in links}
    with_samples = set(Sample.objects.filter(execution__experiment=e).values_list("execution_id", flat=True))

    def cell(run, slot):
        l = by.get((run.id, slot["id"]))
        if l is None:
            return None
        v, f = l.formulation_version, l.formulation_version.formulation
        return {"formulation_id": str(f.id), "code": f.code, "version_id": str(v.id), "version_no": v.version_no,
                "latest_version_no": latest.get(f.id, v.version_no), "table_id": str(f.table_id) if f.table_id else None,  # 표가 없는 옛 자료실 배합(A-103)은 null
                "table_code": f.table.table_code if f.table_id else None, "table_name": f.table.name if f.table_id else None}

    out_runs, warnings = [], []
    for r in runs:
        cells = {s["id"]: cell(r, s) for s in e.slots}
        warnings += [{"code": "EMPTY_SLOT", "run_id": str(r.id), "run_no": r.run_no, "slot_id": sid} for sid, c in cells.items() if c is None]
        out_runs.append({"id": str(r.id), "run_no": r.run_no, "has_results": r.id in with_samples,
                         "label": " / ".join(c["code"] if c else "—" for c in cells.values()), "formulations": cells})
    owner = User.objects.filter(id=e.created_by_id).first()
    atts = e.attachments.select_related("asset_version__scan").order_by("added_at")
    return {
        "id": str(e.id), "project_id": str(e.project_id), "project_code": e.project.code, "code": e.code, "title": e.title,
        "status": e.status, "work_date": e.work_date.isoformat() if e.work_date else None,
        "purpose": e.purpose, "method": e.method, "conclusion": e.conclusion,
        "slots": [{"id": x["id"], "name": x["name"], "table_id": x.get("table_id")} for x in e.slots],
        "runs": out_runs, "warnings": warnings, "result_table": result_table(e),
        "attachments": [{"id": str(a.id), "asset_id": str(a.asset_version.asset_id), "asset_version_id": str(a.asset_version_id),
                         "filename": a.asset_version.original_filename, "caption": a.caption,
                         "scan_state": a.asset_version.scan.state, "byte_size": a.asset_version.byte_size} for a in atts],
        "owner": {"id": str(e.created_by_id), "display_name": owner.display_name if owner else ""},
        "created_at": timezone.localtime(e.created_at).isoformat(), "row_version": e.row_version,
    }


def get_experiment(actor: ActorContext, experiment_id) -> dict:
    return _view(readable(actor, experiment_id))


def list_experiments(actor: ActorContext, project_id=None, q=None, mine=False, limit=200) -> list:
    qs = visible(actor).select_related("project")
    if project_id:
        qs = qs.filter(project=_project_read(actor, project_id))
    if mine:
        qs = qs.filter(created_by_id=actor.user_id)
    if (q or "").strip():
        qs = qs.filter(Q(code__icontains=q.strip()) | Q(title__icontains=q.strip()))
    from apps.accounts.models import User

    qs = qs.order_by(F("work_date").desc(nulls_last=True), "-code")
    rows = list(qs[:limit] if limit else qs)  # shortcut: 200건 고정, 실험이 그보다 많아지면 페이지 나누기
    names = dict(User.objects.filter(id__in={e.created_by_id for e in rows}).values_list("id", "display_name"))
    runs = {}
    for eid in ExecutionRecord.objects.filter(experiment__in=rows).values_list("experiment_id", flat=True):
        runs[eid] = runs.get(eid, 0) + 1
    return [{"id": str(e.id), "project_id": str(e.project_id), "project_code": e.project.code, "code": e.code, "title": e.title,
             "status": e.status, "work_date": e.work_date.isoformat() if e.work_date else None,
             "owner": {"id": str(e.created_by_id), "display_name": names.get(e.created_by_id, "")},
             "run_count": runs.get(e.id, 0), "row_version": e.row_version} for e in rows]


# ---- 만들기·불러오기·수정·제출·폐기 ----

def _load_into(target: Experiment, src: Experiment) -> tuple:
    """목적·방법을 덮어쓰고 칸 구성·결과 열을 복사한다. 차시가 있으면 칸은, 결과 값이 있으면 열은 그대로 둔다
    -> (slots_kept, columns_kept, columns_dropped). 호출자가 저장한다."""
    from apps.catalog.results import carry_columns, has_table_samples

    target.purpose, target.method = src.purpose, src.method
    slots_kept, columns_kept = target.executions.exists(), has_table_samples(target)
    if not slots_kept:
        target.slots = [dict(s) for s in src.slots]
        if target.project_id != src.project_id:  # 다른 프로젝트의 배합표를 가리키지 않게 이름만 복사한다(D-73)
            for s in target.slots:
                s.pop("table_id", None)
    dropped = []
    if not columns_kept:
        target.measurement_template_version_id, target.extra_item_ids, dropped = carry_columns(src)
    return slots_kept, columns_kept, dropped


def register_experiment(actor: ActorContext, data: dict, meta: CommandMeta) -> UUID:
    if "code" in data:
        raise ValidationFailedError(fields={"code": "실험번호는 자동으로 붙어요(A-63)."})
    project = _project_write(actor, data.get("project_id"))
    wd = date_or_none(data.get("work_date"), "work_date") or _today()
    title = text(data.get("title"), "title", required=False, max_len=300)
    src = readable(actor, data["copy_from"]) if data.get("copy_from") else None

    def apply():
        Project.objects.select_for_update().get(id=project.id)  # 번호 발급 직렬화
        code = next_experiment_code(project, wd)
        e = Experiment(project=project, code=code, title=title, work_date=wd, created_by_id=actor.user_id)
        if src:
            _load_into(e, src)
        e.save()
        _ev(actor, "experiment.created", e, meta, src.code if src else "", code)
        return e.id, 0

    return run_once(actor, "experiments.create", str(project.id), meta, {"wd": str(wd), "t": title, "cf": str(src and src.id)}, apply).resource_id


def _ref(field, value):
    return f"{field}#{hashlib.sha256(value.encode()).hexdigest()[:8]}/{len(value)}"


def update_experiment(actor: ActorContext, experiment_id, data: dict, expected: int, meta: CommandMeta):
    e = writable(actor, experiment_id)
    bad = {k: "수정할 수 없는 항목이에요." for k in data if k not in FIELDS and k != "expected_row_version"}
    if bad:
        raise ValidationFailedError(fields=bad)
    new = {}
    for k in FIELDS:
        if k in data:
            if not isinstance(data[k], str):
                raise ValidationFailedError(fields={k: "글자로 입력하세요."})
            v = data[k]
            if k == "title":
                v = v.strip()
            limit = 300 if k == "title" else MAX_TEXT
            if len(v) > limit:
                raise ValidationFailedError(fields={k: f"{limit}자 이내로 입력하세요."})
            new[k] = v

    def apply():
        locked = _lock(e, expected)
        changed = [k for k, v in new.items() if getattr(locked, k) != v]
        if not changed:
            return e.id, locked.row_version
        before, after = [_ref(k, getattr(locked, k)) for k in changed], [_ref(k, new[k]) for k in changed]
        for k in changed:
            setattr(locked, k, new[k])
        locked.save(update_fields=changed)
        _ev(actor, "experiment.updated", e, meta, ",".join(before), ",".join(after))
        return e.id, _bump(locked)

    return run_once(actor, "experiments.update", str(e.id), meta, {"v": expected, **new}, apply)


def submit_experiment(actor: ActorContext, experiment_id, expected: int, meta: CommandMeta) -> dict:
    e = writable(actor, experiment_id)

    def apply():
        locked = _lock(e, expected)
        if locked.status != "DRAFT":
            raise StateConflictError("이미 제출한 실험이에요.")
        locked.status = "SUBMITTED"
        locked.save(update_fields=["status"])
        _ev(actor, "experiment.submitted", e, meta, "DRAFT", "SUBMITTED")
        return e.id, _bump(locked)

    run_once(actor, "experiments.submit", str(e.id), meta, {"v": expected}, apply)
    return get_experiment(actor, e.id)


def discard_experiment(actor: ActorContext, experiment_id, data: dict, meta: CommandMeta):
    """O-34: 초안 폐기. 기록은 남기고(규칙 5·10) 누구에게도 보이지 않는다. 만든 사람만, 초안일 때만."""
    reason = text(data.get("reason"), "reason", max_len=500)
    e = writable(actor, experiment_id, void_ok=True)  # 같은 요청키 재전송이 첫 결과를 받도록

    def apply():
        locked = Experiment.objects.select_for_update().get(id=e.id)
        if locked.status != "DRAFT":
            raise StateConflictError("제출한 실험은 폐기할 수 없어요.")
        locked.status = "VOID"
        locked.save(update_fields=["status"])
        _ev(actor, "experiment.discarded", e, CommandMeta(meta.request_id, meta.idempotency_key, reason), "DRAFT", "VOID")
        return e.id, _bump(locked)

    return run_once(actor, "experiments.discard", str(e.id), meta, {"r": reason}, apply)


def load_from(actor: ActorContext, experiment_id, source_id, expected: int, meta: CommandMeta) -> dict:
    e = writable(actor, experiment_id)
    src = readable(actor, source_id)
    if src.id == e.id:
        raise ValidationFailedError(fields={"source_id": "같은 실험이에요."})
    kept = []

    def apply():
        locked = _lock(e, expected)
        kept.append(_load_into(locked, src))
        locked.save(update_fields=["purpose", "method", "slots", "measurement_template_version", "extra_item_ids"])
        _ev(actor, "experiment.loaded_from", e, meta, src.code, e.code)
        return e.id, _bump(locked)

    run_once(actor, "experiments.load_from", str(e.id), meta, {"v": expected, "s": str(src.id)}, apply)
    from apps.catalog.results import has_table_samples

    slots_kept, columns_kept, dropped = kept[0] if kept else (e.executions.exists(), has_table_samples(e), [])
    return {"experiment": get_experiment(actor, e.id), "slots_kept": slots_kept, "columns_kept": columns_kept, "columns_dropped": dropped}


# ---- 배합 칸 ----

def put_slots(actor: ActorContext, experiment_id, data: dict, expected: int, meta: CommandMeta) -> dict:
    e = writable(actor, experiment_id)
    raw = data.get("slots")
    if not isinstance(raw, list) or not 1 <= len(raw) <= MAX_SLOTS:
        raise ValidationFailedError(fields={"slots": "배합 칸은 1~6개예요."})
    known, seen, req = {s["id"] for s in e.slots}, set(), []
    for s in raw:
        s = s if isinstance(s, dict) else {}
        name = str(s.get("name") or "").strip()
        if len(name) > MAX_SLOT_NAME:
            raise ValidationFailedError(fields={"slots": "칸 이름은 50자 이내예요."})
        sid = s.get("id")
        if sid is not None and (sid not in known or sid in seen):
            raise ValidationFailedError(fields={"slots": "모르는 칸이에요."})
        seen.add(sid)
        req.append((sid, name))

    def apply():
        locked = _lock(e, expected)
        old = locked.slots
        removed = [s for s in old if s["id"] not in {sid for sid, _ in req}]
        if removed and ExecutionFormulation.objects.filter(execution__experiment=locked, slot_id__in=[s["id"] for s in removed]).exists():
            used = set(ExecutionFormulation.objects.filter(execution__experiment=locked).values_list("slot_id", flat=True))
            raise ValidationFailedError(fields={"slots": "배합이 들어 있는 칸은 지울 수 없어요: " + ", ".join(s["name"] or s["id"] for s in removed if s["id"] in used)})
        linked = {s["id"]: s["table_id"] for s in old if s.get("table_id")}  # 이름을 고쳐도 배합표 연결은 남는다(D-73)
        new = [{"id": sid or "s" + secrets.token_hex(4), "name": name, **({"table_id": linked[sid]} if sid in linked else {})} for sid, name in req]
        if new == old:
            return e.id, locked.row_version
        locked.slots = new
        locked.save(update_fields=["slots"])
        _ev(actor, "experiment.slots_changed", e, meta, " | ".join(s["name"] for s in old), " | ".join(s["name"] for s in new))
        return e.id, _bump(locked)

    run_once(actor, "experiments.slots", str(e.id), meta, {"v": expected, "s": [list(x) for x in req]}, apply)
    return get_experiment(actor, e.id)


# ---- 번호 입력 문법 (6.6) ----

Entry = namedtuple("Entry", "raw left right")  # right=None이면 단일
_ASCII_DIGITS = re.compile(r"\d+", re.ASCII)
REASONS = {
    "NOT_FOUND": "없는 배합번호예요.", "NO_VERSION": "값이 없는 배합이에요(번호만 있음).",
    "AMBIGUOUS": "같은 번호가 여러 개예요. 전체 번호로 입력하세요.", "NEED_TABLE": "숫자만 입력하려면 배합표를 고르세요.",
    "BAD_RANGE": "범위를 확인하세요(같은 배합표, 작은 번호~큰 번호, 50개 이내).",
}


def parse_entries(raw: str) -> list:
    """구분자 `,` `;` 줄바꿈(NFKC 먼저). 항목 안의 공백은 모두 지운다. 범위는 `~` 또는 숫자-숫자."""
    norm = unicodedata.normalize("NFKC", str(raw or "")).replace("〜", "~")
    out = []
    for item in re.split(r"[,;\r\n]", norm):
        item = "".join(item.split())
        if not item:
            continue
        if "~" in item:
            left, _, right = item.partition("~")
            out.append(Entry(item, left, right))
        elif (m := re.fullmatch(r"(\d+)-(\d+)", item, re.ASCII)):
            out.append(Entry(item, m[1], m[2]))
        else:
            out.append(Entry(item, item, None))
    return out


def _serial(code):
    m = re.search(r"(\d+)$", code_key(code), re.ASCII)
    return int(m[1]) if m else None


class _Resolver:
    def __init__(self, project_id, table_id):
        self.tables = list(FormulationTable.objects.filter(project_id=project_id))
        self.table = None
        if table_id:
            self.table = next((t for t in self.tables if t.id == uuid_of(table_id, "table_id")), None)
            if self.table is None:
                raise ValidationFailedError(fields={"table_id": "이 프로젝트의 배합표가 아니에요."})
        elif len(self.tables) == 1:
            self.table = self.tables[0]
        self.rows = list(Formulation.objects.filter(table__in=self.tables).select_related("table")
                         .order_by("table__table_position", "seq"))

    def in_table(self, coll_id, n):
        return [f for f in self.rows if f.table_id == coll_id and _serial(f.code) == n]

    def single(self, text_):
        """(배합, None) 또는 (None, 사유)."""
        for hits in ([f for f in self.rows if f.code_key == text_], [f for f in self.rows if f.code_key.lower() == text_.lower()]):
            if len(hits) == 1:
                return hits[0], None
            if len(hits) > 1:
                return None, "AMBIGUOUS"
        if _ASCII_DIGITS.fullmatch(text_):
            if not self.tables:
                return None, "NOT_FOUND"
            if self.table is None:
                return None, "NEED_TABLE"
            hits = self.in_table(self.table.id, int(text_))
            return (hits[0], None) if len(hits) == 1 else (None, "AMBIGUOUS" if hits else "NOT_FOUND")
        return None, "NOT_FOUND"

    def expand(self, en: Entry):
        """항목 하나 -> ([배합...], [(text, reason)...]) 입력 순서 유지."""
        if en.right is None:
            f, why = self.single(en.left)
            return ([f], []) if f else ([], [(en.raw, why)])
        if not en.left or not en.right:
            return [], [(en.raw, "BAD_RANGE")]
        left, why = self.single(en.left)
        if left is None:
            return [], [(en.raw, why)]
        start = _serial(left.code)
        if _ASCII_DIGITS.fullmatch(en.right):
            end = int(en.right)
        else:
            right, _ = self.single(en.right)
            end = _serial(right.code) if right and right.table_id == left.table_id else None
        if start is None or end is None or start > end or end - start + 1 > MAX_RANGE:
            return [], [(en.raw, "BAD_RANGE")]
        width = len(re.search(r"(\d+)$", left.code)[1])
        found, missing = [], []
        for n in range(start, end + 1):
            hits = self.in_table(left.table_id, n)
            if len(hits) == 1:
                found.append(hits[0])
            else:
                missing.append((re.sub(r"\d+$", str(n).zfill(width), left.code), "AMBIGUOUS" if hits else "NOT_FOUND"))
        return found, missing


def _resolve(project_id, data: dict):
    """요청의 text/formulation_ids -> ([(배합, 최신 버전)], [unresolved])."""
    rv = _Resolver(project_id, data.get("table_id"))
    found, bad = [], []  # bad: (순서, text, reason)
    if data.get("formulation_ids"):
        ids = [uuid_of(i, "formulation_ids") for i in data["formulation_ids"]]
        have = {f.id: f for f in Formulation.objects.filter(id__in=ids).select_related("table")}
        mine = {f.id for f in rv.rows}
        for i in ids:
            if i not in have:
                raise NotFoundError()
            if i in mine:
                found.append(have[i])
            else:
                bad.append((have[i].code, "NOT_FOUND"))
    else:
        entries = parse_entries(data.get("text"))
        for en in entries:
            f, b = rv.expand(en)
            found += f
            bad += b
    if len(found) + len(bad) > MAX_ENTRIES:
        raise ValidationFailedError(fields={"entries": "한 번에 100개까지 넣어요."})
    latest = {}
    for v in FormulationVersion.objects.filter(formulation_id__in={f.id for f in found}).order_by("version_no"):
        latest[v.formulation_id] = v
    ok = []
    for f in found:
        if f.id in latest:
            ok.append((f, latest[f.id]))
        else:
            bad.append((f.code, "NO_VERSION"))
    return ok, [{"text": t, "reason": r, "message": REASONS[r]} for t, r in bad]


def _label(v):
    return f"{v.formulation.code}v{v.version_no}"


def link_formulations(actor: ActorContext, experiment_id, data: dict, expected: int, meta: CommandMeta) -> dict:
    e = writable(actor, experiment_id)
    slot_id = data.get("slot_id")
    if slot_id not in {s["id"] for s in e.slots}:
        raise ValidationFailedError(fields={"slot_id": "모르는 칸이에요."})
    modes = [k for k in ("text", "formulation_ids", "clear") if data.get(k)]
    if len(modes) != 1:
        raise ValidationFailedError(fields={"entries": "번호 입력과 선택 중 하나만 보내세요."})
    run = None
    if data.get("run_id"):
        run = e.executions.filter(id=uuid_of(data["run_id"], "run_id")).first()
        if run is None:
            raise NotFoundError()
    elif modes[0] == "clear":
        raise ValidationFailedError(fields={"entries": "비우려면 행(No.)을 지정하세요."})
    clear = modes[0] == "clear"
    found, unresolved = ([], []) if clear else _resolve(e.project_id, data)
    if run and not clear and (len(found) != 1 or unresolved):
        raise ValidationFailedError(fields={"entries": f"{unresolved[0]['text']}: {unresolved[0]['message']}" if unresolved
                                            else "한 행의 한 칸에는 배합 하나만 넣어요."})

    def apply():
        locked = _lock(e, expected)
        if run:
            return _set_one(actor, locked, run, slot_id, None if clear else found[0][1], meta)
        if not found:
            return e.id, locked.row_version
        runs = list(locked.executions.order_by("run_no"))
        filled = set(ExecutionFormulation.objects.filter(execution__in=runs, slot_id=slot_id).values_list("execution_id", flat=True))
        empty = [r for r in runs if r.id not in filled]
        parts = []
        for _, v in found:
            r = empty.pop(0) if empty else _new_run(actor, locked)
            ExecutionFormulation.objects.create(execution=r, slot_id=slot_id, formulation_version=v)
            parts.append(f"{slot_id}:{_label(v)}")
        _ev(actor, "experiment.formulation_linked", e, meta, "", _clip(parts))
        return e.id, _bump(locked)

    run_once(actor, "experiments.link", str(e.id), meta,
             {"v": expected, "s": slot_id, "r": str(run and run.id), "c": clear, "f": [str(f.id) for f, _ in found]}, apply)
    return {"experiment": get_experiment(actor, e.id), "unresolved": unresolved}


def select_formulations(actor: ActorContext, experiment_id, data: dict, expected: int, meta: CommandMeta) -> dict:
    """배합 선택 반영 명령(T48, D-74): `formulation_ids` = 끝난 뒤 실험에 들어 있어야 하는 배합 전부. 한 트랜잭션, 버전은 한 번.

    빠지는 배합이 하나라도 든 행은 통째로 지운다(O-91). 그래서 남는 행의 칸만 비우는 일(formulation_unlinked)은 없다."""
    e = writable(actor, experiment_id)
    raw = data.get("formulation_ids")
    try:
        if not isinstance(raw, list) or not all(isinstance(i, str) for i in raw):
            raise ValueError
        want = {UUID(i) for i in raw}
    except ValueError:
        raise ValidationFailedError(fields={"formulation_ids": "배합을 다시 고르세요."})

    def apply():
        locked = _lock(e, expected)
        links = list(ExecutionFormulation.objects.filter(execution__experiment=locked).select_related("formulation_version__formulation"))
        now = {l.formulation_version.formulation_id for l in links}
        drop, add = now - want, want - now
        if not drop and not add:
            return e.id, locked.row_version
        if len(add) > MAX_ENTRIES:
            raise ValidationFailedError(fields={"formulation_ids": "한 번에 100개까지 넣어요."})
        have = {f.id: f for f in Formulation.objects.filter(id__in=add).select_related("table")}
        if len(have) != len(add):
            raise NotFoundError()
        if any(f.table is None or f.table.project_id != locked.project_id for f in have.values()):
            raise ValidationFailedError(fields={"formulation_ids": "이 프로젝트 배합표의 배합만 넣을 수 있어요."})
        latest = {}
        for v in FormulationVersion.objects.filter(formulation_id__in=add).order_by("version_no"):
            latest[v.formulation_id] = v
        novalue = [f.code for f in have.values() if f.id not in latest]
        if novalue:
            raise ValidationFailedError(fields={"formulation_ids": "값이 없는 배합이에요(번호만 있음): " + ", ".join(novalue)})

        # 1·2. 빠지는 배합이 든 행은 통째로(결과 값 포함) 지운다. 지우기를 넣기보다 먼저 해야 새 배합이 그 행의 결과 값을 물려받지 않는다.
        hit = {l.execution_id for l in links if l.formulation_version.formulation_id in drop}
        for run in locked.executions.filter(id__in=hit).order_by("run_no"):
            _delete_run(actor, locked, run, meta)

        # 3. 넣기: 배합표 순서대로, 배합표마다 칸을 찾고(없으면 만들고) 그 칸이 빈 행부터 채운다.
        old_slots, slots = locked.slots, [dict(s) for s in locked.slots]
        used = set(ExecutionFormulation.objects.filter(execution__experiment=locked).values_list("slot_id", flat=True))
        groups = {}
        for f in sorted(have.values(), key=lambda f: (f.table.table_position, f.seq)):
            groups.setdefault(f.table, []).append(f)
        for table, fs in groups.items():
            slot = next((s for s in slots if s.get("table_id") == str(table.id)), None)
            if slot is None:
                loose = [s for s in slots if not s.get("table_id")]
                slot = (next((s for s in loose if s["name"].strip() == table.name), None)
                        or next((s for s in loose if not s["name"].strip() and s["id"] not in used), None))
                if slot is None:
                    if len(slots) >= MAX_SLOTS:
                        raise ValidationFailedError(fields={"slots": "배합 칸은 6개까지예요. 안 쓰는 칸을 지운 뒤 다시 고르세요."})
                    slot = {"id": "s" + secrets.token_hex(4), "name": ""}
                    slots.append(slot)
                slot["name"] = slot["name"].strip() or table.name[:MAX_SLOT_NAME]
                slot["table_id"] = str(table.id)
            runs = list(locked.executions.order_by("run_no"))
            filled = set(ExecutionFormulation.objects.filter(execution__in=runs, slot_id=slot["id"]).values_list("execution_id", flat=True))
            empty = [r for r in runs if r.id not in filled]
            parts = []
            for f in fs:
                r = empty.pop(0) if empty else _new_run(actor, locked)
                ExecutionFormulation.objects.create(execution=r, slot_id=slot["id"], formulation_version=latest[f.id])
                parts.append(f"{slot['id']}:{_label(latest[f.id])}")
            _ev(actor, "experiment.formulation_linked", locked, meta, "", _clip(parts))
        if slots != old_slots:
            locked.slots = slots
            locked.save(update_fields=["slots"])
            _ev(actor, "experiment.slots_changed", locked, meta, " | ".join(s["name"] for s in old_slots), " | ".join(s["name"] for s in slots))
        return e.id, _bump(locked)

    run_once(actor, "experiments.select_formulations", str(e.id), meta, {"v": expected, "f": sorted(str(i) for i in want)}, apply)
    return get_experiment(actor, e.id)


def _new_run(actor, locked: Experiment, executed=None) -> ExecutionRecord:
    locked.run_seq += 1
    return ExecutionRecord.objects.create(experiment=locked, run_no=locked.run_seq, created_by_id=actor.user_id,
                                          executed_date=executed or locked.work_date or _today())


def _set_one(actor, locked, run, slot_id, version, meta):
    link = ExecutionFormulation.objects.filter(execution=run, slot_id=slot_id).select_related("formulation_version__formulation").first()
    if version is None and link is None:
        return locked.id, locked.row_version
    kept = " (결과 유지)" if Sample.objects.filter(execution=run).exists() else ""  # A-80: 값 있는 차시도 바꾸고 값은 그대로 둔다
    old = _label(link.formulation_version) if link else ""
    if version is None:
        link.delete()
        _ev(actor, "experiment.formulation_unlinked", locked, meta, f"{locked.code}#{run.run_no} {slot_id}:{old}", kept.strip())
    else:
        if link:
            link.formulation_version = version
            link.save(update_fields=["formulation_version"])
        else:
            ExecutionFormulation.objects.create(execution=run, slot_id=slot_id, formulation_version=version)
        _ev(actor, "experiment.formulation_linked", locked, meta, old, f"{slot_id}:{_label(version)}{kept}")
    return locked.id, _bump(locked)


def _delete_run(actor, locked: Experiment, run: ExecutionRecord, meta) -> None:
    """행 하나와 그 결과 값·표용 시료·배합 연결을 지우고 감사기록을 남긴다. 옛 시료·로트 기록이 있으면 StateConflictError. 버전은 부른 쪽이 올린다."""
    samples = list(Sample.objects.filter(execution=run))
    if run.materials.exists() or not all(s.is_table for s in samples):  # A-80: 표용 시료의 값은 함께 지운다
        raise StateConflictError("옛 시료나 로트 기록이 있는 행은 지울 수 없어요.")
    results = MeasurementResult.objects.filter(sample__in=samples)
    n = results.count()
    results.delete()
    Sample.objects.filter(id__in=[s.id for s in samples]).delete()
    codes = dict(ExecutionFormulation.objects.filter(execution=run).values_list("slot_id", "formulation_version__formulation__code"))
    name = " / ".join(codes.get(s["id"], "—") for s in locked.slots)
    ExecutionFormulation.objects.filter(execution=run).delete()
    run.delete()
    _ev(actor, "experiment.run_deleted", locked, meta, f"{locked.code}#{run.run_no} {name}" + (f" (결과 {n}개)" if n else ""), "")


def delete_run(actor: ActorContext, experiment_id, run_id, expected: int, meta: CommandMeta) -> dict:
    e = writable(actor, experiment_id)
    run = e.executions.filter(id=uuid_of(run_id, "run_id")).first()
    if run is None:
        raise NotFoundError()

    def apply():
        locked = _lock(e, expected)
        _delete_run(actor, locked, run, meta)
        return e.id, _bump(locked)

    run_once(actor, "experiments.run_delete", str(e.id), meta, {"v": expected, "r": str(run.id)}, apply)
    return get_experiment(actor, e.id)


def list_project_formulations(actor: ActorContext, project_id, q=None, table_id=None) -> list:
    project = _project_read(actor, project_id)
    qs = Formulation.objects.filter(table__project=project).select_related("table")
    if table_id:
        qs = qs.filter(table_id=uuid_of(table_id, "table_id"))
    key = "".join(unicodedata.normalize("NFKC", str(q or "")).lower().split())
    # shortcut: 프로젝트 배합 전체 로드 후 파이썬 필터, 수천 건을 넘으면 DB 검색으로 바꾼다
    rows = [f for f in qs.order_by("table__table_position", "seq") if key in f.code_key.lower()][:20]
    latest = {}
    for v in FormulationVersion.objects.filter(formulation__in=rows).order_by("version_no"):
        latest[v.formulation_id] = v
    return [{"formulation_id": str(f.id), "code": f.code, "table_id": str(f.table_id), "table_code": f.table.table_code,
             "table_name": f.table.name, "table_role": f.table.table_role,
             "latest_version_id": str(latest[f.id].id) if f.id in latest else None,
             "latest_version_no": latest[f.id].version_no if f.id in latest else None} for f in rows]


# ---- 첨부 ----

def begin_attachment_upload(actor: ActorContext, experiment_id, data: dict, meta: CommandMeta) -> UUID:
    from apps.assets.contracts import UploadInput
    from apps.assets.services import begin_upload

    e = writable(actor, experiment_id)  # 바이트를 받기 전에 거부한다
    return begin_upload(actor, UploadInput(str(data.get("filename") or ""), data.get("byte_size"), None, True), meta)  # for_experiment: 제출 전 숨김(A-77)


def add_attachment(actor: ActorContext, experiment_id, data: dict, meta: CommandMeta) -> dict:
    from apps.assets.services import _readable_version

    e = writable(actor, experiment_id)
    av = _readable_version(actor, data.get("asset_version_id"))  # 보이지 않는 원본은 404
    if not av.asset.for_experiment:  # 전원 공개 원본을 초안 실험에 붙여 숨김 규칙을 흐리지 않는다
        raise ValidationFailedError(fields={"asset_version_id": "실험 첨부로 올린 원본만 붙일 수 있어요."})
    caption = text(data.get("caption"), "caption", required=False, max_len=200)

    def apply():
        _, new = ExperimentAttachment.objects.get_or_create(
            experiment=e, asset_version=av, defaults={"caption": caption, "added_by_id": actor.user_id})
        if new:
            _ev(actor, "experiment.attachment_added", e, meta, "", f"asset_version:{av.id}")
        return e.id, 0

    run_once(actor, "experiments.attach", str(e.id), meta, {"a": str(av.id), "c": caption}, apply)
    return get_experiment(actor, e.id)


def remove_attachment(actor: ActorContext, experiment_id, attachment_id, meta: CommandMeta) -> dict:
    e = writable(actor, experiment_id)
    att = e.attachments.filter(id=uuid_of(attachment_id, "attachment_id")).first()
    if att is None:
        raise NotFoundError()

    def apply():
        vid = att.asset_version_id
        att.delete()
        _ev(actor, "experiment.attachment_removed", e, meta, "", f"asset_version:{vid}")
        return e.id, 0

    run_once(actor, "experiments.detach", str(e.id), meta, {"a": str(att.id)}, apply)
    return get_experiment(actor, e.id)
