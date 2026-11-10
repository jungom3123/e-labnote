"""T22 — FR-026 / AT-077, AT-078 (A-22, A-26, A-27, D-18, D-19, D-23)."""
import pytest

from tests.conftest import actor_for, meta
from tests.integration.test_submission import world  # noqa: F401

pytestmark = pytest.mark.django_db


# ---- 해석·표기 ----

def test_parse_and_render_three_formats():
    from apps.catalog.numbering import parse, render

    assert parse("HASH", "PAM", "# 21") == ("", 21, 2)
    assert parse("F", "PAM", "F 1") == ("", 1, 1)
    assert parse("F", "PAM", "F016") == ("", 16, 3)
    assert parse("PROJECT_EXP", "PAM", "PAM-T260401-11") == ("T260401", 11, 2)
    assert parse("PROJECT_EXP", "PAM", "PAM-A-1-07") == ("A-1", 7, 2)  # 직접 입력한 실험번호에 하이픈
    assert parse("PROJECT_EXP", "PAM", "TCP-T250107-07") is None
    assert parse("F", "PAM", "# 21") is None and parse("HASH", "PAM", "F1") is None
    assert render("HASH", "PAM", "", 21, 1) == "# 21"
    assert render("F", "PAM", "", 7, 1) == "F7"
    assert render("PROJECT_EXP", "PAM", "T260401", 7, 2) == "PAM-T260401-07"


def test_project_serial_parse_render_and_isolation_from_format3():
    """AT-099: 새 형식 `약어-일련번호`(A-63)."""
    from apps.catalog.numbering import parse, render

    assert parse("PROJECT_SERIAL", "PAM", "PAM-011") == ("", 11, 3)
    assert parse("PROJECT_SERIAL", "PAM", "pam-011") == ("", 11, 3) and parse("PROJECT_SERIAL", "PAM", "PAM - 011") == ("", 11, 3)
    assert parse("PROJECT_SERIAL", "PAM", "PAM-T260401-11") is None  # 형식 3 번호를 오인식하지 않는다
    assert render("PROJECT_SERIAL", "PAM", "", 11, 3) == "PAM-011"


# ---- 발급 ----

def setup_format(world, fmt):
    from apps.projects.services import get_project, update_project

    v = get_project(actor_for(world.admin), world.project)["row_version"]
    update_project(actor_for(world.admin), world.project, {"formulation_format": fmt}, v, meta())
    own_default_table(world)


def own_default_table(world):
    """코드 없는 옛 기본 표를 writer 소유로 만든다(표 코드 없이는 새로 만들 수 없으므로 옛 데이터를 흉내 낸다). 이미 있으면 그대로."""
    from apps.audit.services import append_event
    from apps.catalog.models import Collection
    from apps.catalog.numbering import formulation_table
    from apps.core.contracts import ResourceRef
    from apps.projects.models import Project

    project = Project.objects.get(id=world.project)
    if Collection.objects.filter(project=project, is_formulation_table=True).exists():
        return Collection.objects.filter(project=project, is_formulation_table=True).order_by("table_position").first().id
    table = formulation_table(project)
    append_event(actor_for(world.writer), "formulation_table.created", ResourceRef("collection", table.id), meta(), after_ref=table.name)
    return table.id


def issue(world, user=None, **data):
    own_default_table(world)
    from apps.imports.table import issue_formulation

    return issue_formulation(actor_for(user or world.writer), world.project, data, meta())["code"]


def test_no_format_issues_project_serial_without_storing_it(world):
    """AT-099: 형식을 고르지 않은 프로젝트는 `약어-일련번호`(3자리)로 발급하고 형식은 저장하지 않는다."""
    from apps.projects.models import Project

    assert [issue(world), issue(world)] == ["P-1-001", "P-1-002"]
    assert issue(world, serial=20) == "P-1-020" and issue(world) == "P-1-021"
    assert Project.objects.get(id=world.project).formulation_format is None


def test_serial_follows_last_row_and_skips_used(world):
    setup_format(world, "F")
    assert [issue(world), issue(world)] == ["F1", "F2"]
    assert issue(world, serial=10) == "F10"
    assert issue(world) == "F11"


def test_requested_serial_already_used_is_rejected(world):
    from apps.core.errors import ValidationFailedError

    setup_format(world, "F")
    issue(world)
    with pytest.raises(ValidationFailedError):
        issue(world, serial=1)


def test_auto_serial_skips_values_already_taken(world):
    setup_format(world, "F")
    issue(world, serial=3)
    issue(world, serial=2)  # 마지막 행 = F2, 다음 F3은 이미 있음
    assert issue(world) == "F4"


def test_last_row_not_matching_format_restarts_at_one(world):
    own_default_table(world)
    from apps.catalog.numbering import register_legacy_code

    setup_format(world, "HASH")
    register_legacy_code(world.project, "OLD-7")
    assert issue(world) == "# 1"


def test_whitespace_variants_are_the_same_number(world):
    own_default_table(world)
    from apps.catalog.numbering import register_legacy_code
    from apps.core.errors import ValidationFailedError

    setup_format(world, "F")
    register_legacy_code(world.project, "F 5")
    assert issue(world) == "F6"
    with pytest.raises(ValidationFailedError):
        register_legacy_code(world.project, "F5")


def test_format3_cannot_be_chosen_but_existing_format3_continues_as_serial(world):
    """AT-099: 형식 3 신규 선택 422(A-49). DB에 이미 있는 형식 3 프로젝트는 기존 번호를 읽고 새 행은 약어-일련번호."""
    own_default_table(world)
    from apps.catalog.numbering import register_legacy_code
    from apps.core.errors import ValidationFailedError
    from apps.imports.table import get_table
    from apps.projects.models import Project
    from apps.projects.services import get_project

    with pytest.raises(ValidationFailedError):
        setup_format(world, "PROJECT_EXP")
    Project.objects.filter(id=world.project).update(formulation_format="PROJECT_EXP")
    register_legacy_code(world.project, "P-1-T260401-11")
    register_legacy_code(world.project, "P-1-T260402-01")
    assert [issue(world), issue(world)] == ["P-1-012", "P-1-013"]
    assert get_table(actor_for(world.writer), world.project)["format"] == "PROJECT_SERIAL"
    assert get_project(actor_for(world.admin), world.project)["formulation_format_stored"] == "PROJECT_EXP"


def test_experiment_code_is_rejected(world):
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError):
        issue(world, experiment_code="T250107")


def test_format_locked_after_first_number(world):
    from apps.core.errors import StateConflictError

    setup_format(world, "F")
    setup_format(world, "HASH")  # 아직 번호가 없으면 바꿀 수 있다
    issue(world)
    with pytest.raises(StateConflictError):
        setup_format(world, "F")


def test_unknown_format_rejected(world):
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError):
        setup_format(world, "XYZ")


def test_reviewer_cannot_issue(world):
    from apps.core.errors import PermissionDeniedError

    setup_format(world, "F")
    with pytest.raises(PermissionDeniedError):
        issue(world, user=world.reviewer)


def test_same_request_key_issues_once(world):
    from apps.imports.table import issue_formulation

    setup_format(world, "F")
    m = meta("same-key")
    a = issue_formulation(actor_for(world.writer), world.project, {}, m)
    b = issue_formulation(actor_for(world.writer), world.project, {}, m)
    assert a == b and issue(world) == "F2"
