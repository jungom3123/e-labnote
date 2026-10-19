"""T20 후속 — FR-020 / AT-081 (A-33): 사용자별 알림 설정."""
import datetime as dt

import pytest
from django.utils import timezone

from tests.conftest import actor_for, meta
from tests.integration.test_submission import complete_draft, decide, open_review, submit, world  # noqa: F401

pytestmark = pytest.mark.django_db


def prefs(user, **changes):
    from apps.notifications.services import get_preferences, set_preferences

    if changes:
        return set_preferences(actor_for(user), changes, meta())
    return get_preferences(actor_for(user))


def items(user):
    from apps.notifications.services import list_notifications

    return list_notifications(actor_for(user))


def test_default_preferences(world):
    assert prefs(world.writer) == {"muted_kinds": [], "auto_read_processed": True, "hide_read_after_days": None,
                                   "grouping": "NOTE", "show_unread_badge": True}


def test_muted_result_kinds_are_hidden_not_deleted(world):
    from apps.notifications.models import Notification

    v = complete_draft(world)
    rev = submit(world, v)
    decide(world, open_review(rev.id).id, rev.id)
    assert [n["kind"] for n in items(world.writer)] == ["REVIEW_APPROVED"]
    prefs(world.writer, muted_kinds=["REVIEW_APPROVED"])
    assert items(world.writer) == []
    assert Notification.objects.filter(recipient=world.writer).count() == 1
    prefs(world.writer, muted_kinds=[])
    assert len(items(world.writer)) == 1


def test_review_requests_cannot_be_muted(world):
    from apps.core.errors import ValidationFailedError

    with pytest.raises(ValidationFailedError):
        prefs(world.reviewer, muted_kinds=["REVIEW_REQUESTED"])


def test_processed_requests_show_as_read_only_when_enabled(world):
    from apps.notifications.services import unread_summary

    v = complete_draft(world)
    rev = submit(world, v)
    decide(world, open_review(rev.id).id, rev.id, decision="RETURN", reason="보완")
    assert items(world.reviewer)[0]["read"] is True
    assert unread_summary(actor_for(world.reviewer))["unread"] == 0
    prefs(world.reviewer, auto_read_processed=False)
    assert items(world.reviewer)[0]["read"] is False
    assert unread_summary(actor_for(world.reviewer))["unread"] == 1


def test_read_items_older_than_the_window_are_hidden(world):
    from apps.notifications.models import Notification
    from apps.notifications.services import mark_read_many

    submit(world, complete_draft(world))
    submit(world, complete_draft(world))
    mark_read_many(actor_for(world.reviewer), None)
    old = Notification.objects.filter(recipient=world.reviewer).first()
    Notification.objects.filter(id=old.id).update(read_at=timezone.now() - dt.timedelta(days=8))
    prefs(world.reviewer, hide_read_after_days=7)
    assert [n["id"] for n in items(world.reviewer)] != [] and str(old.id) not in {n["id"] for n in items(world.reviewer)}
    assert Notification.objects.filter(id=old.id).exists()


def test_invalid_values_rejected(world):
    from apps.core.errors import ValidationFailedError

    for bad in ({"hide_read_after_days": 5}, {"grouping": "PROJECT"}, {"show_unread_badge": "yes"}, {"unknown": 1}):
        with pytest.raises(ValidationFailedError):
            prefs(world.writer, **bad)


def test_badge_summary_respects_setting(world):
    from apps.notifications.services import unread_summary

    submit(world, complete_draft(world))
    assert unread_summary(actor_for(world.reviewer)) == {"unread": 1, "show_badge": True}
    prefs(world.reviewer, show_unread_badge=False)
    assert unread_summary(actor_for(world.reviewer))["show_badge"] is False


def test_preferences_are_per_user(world):
    prefs(world.writer, grouping="TIME")
    assert prefs(world.reviewer)["grouping"] == "NOTE"
