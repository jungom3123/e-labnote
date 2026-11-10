"""프로젝트 배합번호 형식과 번호 계산 (FR-026, A-22·A-26·A-27·A-49·A-63, D-18·D-19·D-23). 발급 트랜잭션은 imports/table.py."""
import re
from typing import Optional

from django.db import IntegrityError, transaction

from apps.catalog.models import Collection, Formulation, code_key
from apps.core.errors import ValidationFailedError
from apps.projects.models import Project

FORMATS = {"HASH": "# 21", "F": "F1", "PROJECT_SERIAL": "약어-일련번호", "PROJECT_EXP": "프로젝트약어-실험번호-배합번호"}
DEFAULT_WIDTH = {"HASH": 1, "F": 1, "PROJECT_SERIAL": 3, "PROJECT_EXP": 2}  # O-27: 새 형식은 3자리


def parse(fmt: str, project_code: str, code: str) -> Optional[tuple]:
    """(실험번호, 일련번호, 자릿수). 형식과 맞지 않으면 None. 공백은 무시한다."""
    c = code_key(code)
    if fmt == "HASH":
        m = re.fullmatch(r"#(\d+)", c)
    elif fmt == "F":
        m = re.fullmatch(r"[Ff](\d+)", c)
    elif fmt == "PROJECT_SERIAL":
        m = re.fullmatch(re.escape(code_key(project_code)) + r"-(\d+)", c, re.IGNORECASE)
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
    return {"HASH": f"# {n}", "F": f"F{n}", "PROJECT_SERIAL": f"{project_code}-{n}",
            "PROJECT_EXP": f"{project_code}-{experiment}-{n}"}[fmt]


def next_serial(fmt: str, project_code: str, codes: list, requested: Optional[int], extra_used=frozenset()) -> tuple:
    """codes는 프로젝트 안 발급 순. 형식에 맞는 마지막 행 +1, 없으면 1(extra_used가 있으면 그 최댓값 +1). 이미 쓴 값은 건너뛴다(A-27, D-23)."""
    in_range = [p for p in (parse(fmt, project_code, c) for c in codes) if p]
    last = in_range[-1] if in_range else None
    used = {p[1] for p in in_range} | set(extra_used)
    width = last[2] if last else DEFAULT_WIDTH[fmt]
    if requested is not None:
        if requested in used:
            raise ValidationFailedError(fields={"serial": "이미 쓰인 일련번호입니다."})
        return requested, width
    serial = last[1] + 1 if last else (max(extra_used) + 1 if extra_used else 1)
    while serial in used:
        serial += 1
    return serial, width


# ---- 프로젝트 배합표 ----

def formulation_table(project: Project) -> Collection:
    """기본 표 = table_position이 가장 작은 표(동률이면 이름). 없으면 만든다(호출부가 프로젝트 잠금을 잡는다)."""
    coll = Collection.objects.filter(project=project, is_formulation_table=True).order_by("table_position", "name").first()
    return coll or Collection.objects.create(
        project=project, is_formulation_table=True, scope="PROJECT", name=f"{project.code} 배합표")


def table_codes_taken(project: Project) -> list:
    return [c.casefold() for c in Collection.objects.filter(project=project, is_formulation_table=True, table_code__isnull=False)
            .values_list("table_code", flat=True)]


def project_codes(project: Project) -> list:
    """프로젝트의 모든 배합표 행 번호를 발급 순으로."""
    return list(Formulation.objects.filter(collection__project=project, collection__is_formulation_table=True)
                .order_by("seq").values_list("code", flat=True))


def has_numbers(project: Project) -> bool:
    return Formulation.objects.filter(collection__project=project, collection__is_formulation_table=True).exists()


def validate_format(fmt, choosing=True) -> str:
    """choosing=True는 프로젝트 생성·수정에서 고르는 경우. 형식 3은 새로 고를 수 없다(A-49)."""
    allowed = {"HASH", "F", "PROJECT_SERIAL"} | (set() if choosing else {"PROJECT_EXP"})
    if fmt not in allowed:
        raise ValidationFailedError(fields={"formulation_format": "HASH·F·PROJECT_SERIAL 중 하나를 고르세요(형식 3은 새로 고를 수 없습니다)."})
    return fmt


def issue_format(project: Project) -> str:
    """발급에 쓰는 형식. 형식 없음·형식 3 프로젝트는 새 형식으로 발급한다(A-49·A-63). 저장하지 않는다."""
    return project.formulation_format if project.formulation_format in ("HASH", "F", "PROJECT_SERIAL") else "PROJECT_SERIAL"


def register_legacy_code(project_id, code: str, table: Optional[Collection] = None) -> Formulation:
    """권한 검사를 마친 호출부(이관·발급)가 원문 번호를 표에 넣는다. 번호는 프로젝트의 모든 배합표에서 유일하다(공백만 다르면 중복).
    중복 검사는 호출부의 Project 행 잠금에 기댄다(DB 제약은 표 범위)."""
    project = Project.objects.get(id=project_id)
    code = str(code).strip()
    dup = {"code": f"이미 있는 배합번호입니다: {code}"}
    if Formulation.objects.filter(collection__project=project, collection__is_formulation_table=True,
                                  code_key=code_key(code)).exists():
        raise ValidationFailedError(fields=dup)
    try:
        with transaction.atomic():
            return Formulation.objects.create(collection=table or formulation_table(project), code=code, name=code)
    except IntegrityError:
        raise ValidationFailedError(fields=dup)
