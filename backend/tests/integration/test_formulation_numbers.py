"""T22 — FR-026 / AT-077, AT-078 (A-22, A-26, A-27, D-18, D-19, D-23)."""
import datetime as dt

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


def test_experiment_part_defaults_to_work_date():
    from apps.catalog.numbering import experiment_part

    assert experiment_part("", dt.date(2026, 4, 1)) == "T260401"
    assert experiment_part(" 내 실험 3 ", dt.date(2026, 4, 1)) == "내실험3"


# ---- 발급 ----

def setup_format(world, fmt):
    from apps.projects.services import get_project, update_project

    v = get_project(actor_for(world.admin), world.project)["row_version"]
    update_project(actor_for(world.admin), world.project, {"formulation_format": fmt}, v, meta())


def issue(world, user=None, **data):
    from apps.catalog.numbering import issue_formulation

    return issue_formulation(actor_for(user or world.writer), world.project, data, meta())["code"]


def test_issue_requires_format(world):
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError):
        issue(world)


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
    from apps.catalog.numbering import register_legacy_code

    setup_format(world, "HASH")
    register_legacy_code(world.project, "OLD-7")
    assert issue(world) == "# 1"


def test_whitespace_variants_are_the_same_number(world):
    from apps.catalog.numbering import register_legacy_code
    from apps.core.errors import ValidationFailedError

    setup_format(world, "F")
    register_legacy_code(world.project, "F 5")
    assert issue(world) == "F6"
    with pytest.raises(ValidationFailedError):
        register_legacy_code(world.project, "F5")


def test_format3_uses_work_date_and_restarts_per_experiment(world):
    setup_format(world, "PROJECT_EXP")
    d = "2026-04-01"
    assert issue(world, work_date=d) == "P-1-T260401-01"
    assert issue(world, work_date=d) == "P-1-T260401-02"
    assert issue(world, experiment_code="T250107") == "P-1-T250107-01"
    assert issue(world, experiment_code="A-1", serial=5) == "P-1-A-1-05"
    assert issue(world, experiment_code="A-1") == "P-1-A-1-06"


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
    from apps.catalog.numbering import issue_formulation

    setup_format(world, "F")
    m = meta("same-key")
    a = issue_formulation(actor_for(world.writer), world.project, {}, m)
    b = issue_formulation(actor_for(world.writer), world.project, {}, m)
    assert a == b and issue(world) == "F2"
