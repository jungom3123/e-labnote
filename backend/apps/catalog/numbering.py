"""프로젝트 배합번호 형식과 자동 발급 (FR-026, A-22·A-26·A-27, D-18·D-19·D-23)."""
import re
from typing import Optional

from django.db import IntegrityError, transaction

from apps.audit.services import append_event
from apps.authorization.services import authorize
from apps.catalog.models import Collection, Formulation, code_key
from apps.core.contracts import ActorContext, CommandMeta, ResourceRef
from apps.core.errors import StateConflictError, ValidationFailedError
from apps.core.idempotency import run_once
from apps.core.validation import date_or_none, get_or_404
from apps.projects.models import Project

FORMATS = {"HASH": "# 21", "F": "F1", "PROJECT_EXP": "프로젝트약어-실험번호-배합번호"}
DEFAULT_WIDTH = {"HASH": 1, "F": 1, "PROJECT_EXP": 2}


def parse(fmt: str, project_code: str, code: str) -> Optional[tuple]:
    """(실험번호, 일련번호, 자릿수). 형식과 맞지 않으면 None. 공백은 무시한다."""
    c = code_key(code)
    if fmt == "HASH":
        m = re.fullmatch(r"#(\d+)", c)
    elif fmt == "F":
        m = re.fullmatch(r"[Ff](\d+)", c)
    elif fmt == "PROJECT_EXP":
        prefix = code_key(project_code) + "-"
        if not c.lower().startswith(prefix.lower()):
            return None
        experiment, _, serial = c[len(prefix):].rpartition("-")
        return (experiment, int(serial), len(serial)) if experiment and serial.isdigit() else None
    else:
        return None
    return ("", int(m[1]), len(m[1])) if m else None


def render(fmt: str, project_code: str, experiment: str, serial: int, width: int) -> str:
    n = str(serial).zfill(width)
    return {"HASH": f"# {n}", "F": f"F{n}", "PROJECT_EXP": f"{project_code}-{experiment}-{n}"}[fmt]


def experiment_part(entered, work_date) -> str:
    """Author가 넣은 실험번호(형식 자유), 없으면 실험일 `T` + yymmdd(A-26)."""
    entered = code_key(entered or "")
    return entered or "T" + work_date.strftime("%y%m%d")


def next_serial(fmt: str, project_code: str, codes: list, experiment: str, requested: Optional[int]) -> tuple:
    """codes는 표 순서. 같은 범위의 마지막 행이 형식과 맞으면 +1, 아니면 1. 이미 쓴 값은 건너뛴다(A-27, D-23)."""
    parsed = [parse(fmt, project_code, c) for c in codes]
    if fmt == "PROJECT_EXP":
        in_range = [p for p in parsed if p and p[0].lower() == experiment.lower()]
        last = in_range[-1] if in_range else None
    else:
        in_range = [p for p in parsed if p]
        last = parsed[-1] if parsed else None
    used = {p[1] for p in in_range}
    width = last[2] if last else DEFAULT_WIDTH[fmt]
    if requested is not None:
        if requested in used:
            raise ValidationFailedError(fields={"serial": "이미 쓰인 일련번호입니다."})
        return requested, width
    serial = last[1] + 1 if last else 1
    while serial in used:
        serial += 1
    return serial, width


# ---- 프로젝트 배합표 ----

def formulation_table(project: Project) -> Collection:
    coll, _ = Collection.objects.get_or_create(
        project=project, is_formulation_table=True,
        defaults={"scope": "PROJECT", "name": f"{project.code} 배합표"},
    )
    return coll


def table_codes(project: Project) -> list:
    return list(Formulation.objects.filter(collection=formulation_table(project)).order_by("seq").values_list("code", flat=True))


def has_numbers(project: Project) -> bool:
    return Formulation.objects.filter(collection__project=project, collection__is_formulation_table=True).exists()


def validate_format(fmt) -> str:
    if fmt not in FORMATS:
        raise ValidationFailedError(fields={"formulation_format": "HASH·F·PROJECT_EXP 중 하나를 고르세요."})
    return fmt


def register_legacy_code(project_id, code: str) -> Formulation:
    """권한 검사를 마친 호출부(이관 등)가 원문 번호를 그대로 표에 넣는다. 공백만 다른 번호는 중복이다."""
    project = Project.objects.get(id=project_id)
    code = str(code).strip()
    try:
        with transaction.atomic():
            return Formulation.objects.create(collection=formulation_table(project), code=code, name=code)
    except IntegrityError:
        raise ValidationFailedError(fields={"code": f"이미 있는 배합번호입니다: {code}"})


def _positive_int(value, field) -> Optional[int]:
    if value in (None, ""):
        return None
    if isinstance(value, bool) or not str(value).isdigit() or int(value) < 1:
        raise ValidationFailedError(fields={field: "1 이상의 정수를 입력하세요."})
    return int(value)


def issue_formulation(actor: ActorContext, project_id, data: dict, meta: CommandMeta) -> dict:
    """행 (+): 형식에 맞는 다음 번호를 서버가 중복 없이 발급하고 배합표에 행을 만든다."""
    import datetime as dt

    project = get_or_404(Project, project_id, "project_id")
    authorize(actor, "notes.create", ResourceRef("project", project.id))
    if project.status != "ACTIVE":
        raise StateConflictError("진행 중인 프로젝트에서만 배합을 추가할 수 있습니다.")
    fmt = project.formulation_format
    if not fmt:
        raise ValidationFailedError(fields={"formulation_format": "프로젝트 배합번호 형식을 먼저 정하세요."})
    requested = _positive_int(data.get("serial"), "serial")
    experiment = ""
    if fmt == "PROJECT_EXP":
        work_date = date_or_none(data.get("work_date"), "work_date") or dt.date.today()
        experiment = experiment_part(data.get("experiment_code"), work_date)

    def apply():
        Project.objects.select_for_update().get(id=project.id)  # 같은 프로젝트 발급 직렬화
        serial, width = next_serial(fmt, project.code, table_codes(project), experiment, requested)
        code = render(fmt, project.code, experiment, serial, width)
        f = register_legacy_code(project.id, code)
        append_event(actor, "formulation.issued", ResourceRef("formulation", f.id), meta, after_ref=code)
        return f.id, 0

    payload = {"e": experiment, "s": requested}
    r = run_once(actor, "formulations.issue", str(project.id), meta, payload, apply)
    f = Formulation.objects.get(id=r.resource_id)
    return {"id": str(f.id), "code": f.code}

