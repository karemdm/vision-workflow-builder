"""Tests for vision_workflow_builder.activities.models."""

import json
from datetime import UTC

from vision_workflow_builder.activities.models import (
    Activity,
    ActivityPriority,
    ActivityStatus,
    ResumeLevel,
    activity_to_dict,
    new_activity_id,
    utc_now,
)


def make_activity(status: ActivityStatus) -> Activity:
    """Build an activity in a given state.

    Args:
        status: Wanted state.

    Returns:
        The activity.
    """
    now = utc_now()
    return Activity("a", "train", None, "cpu", ActivityPriority.NORMAL, 0, status, now, now)


def test_priority_ranks_order_interactive_first() -> None:
    """Interactive ranks before normal, normal before background."""
    ranks = [priority.rank for priority in ActivityPriority]
    assert ranks == sorted(ranks)
    assert ActivityPriority.INTERACTIVE.rank < ActivityPriority.BACKGROUND.rank


def test_terminal_states() -> None:
    """Done, failed and cancelled are terminal; the others are not."""
    terminal = {status for status in ActivityStatus if make_activity(status).is_terminal}
    assert terminal == {ActivityStatus.DONE, ActivityStatus.FAILED, ActivityStatus.CANCELLED}


def test_defaults() -> None:
    """A new activity has no progress, dependency or payload, and is not resumable."""
    activity = make_activity(ActivityStatus.WAITING)
    assert activity.progress == 0.0
    assert activity.after is None
    assert activity.resumable is ResumeLevel.NO
    assert activity.result is None and activity.error is None


def test_ids_are_unique_and_clock_is_utc() -> None:
    """Identifiers differ and the clock is timezone-aware UTC."""
    assert new_activity_id() != new_activity_id()
    assert utc_now().tzinfo is UTC


def test_activity_to_dict_is_json_safe() -> None:
    """Enumerations become text and times ISO 8601; parameters default to an empty object."""
    activity = make_activity(ActivityStatus.RUNNING)
    values = activity_to_dict(activity)
    assert values["status"] == "running" and values["priority"] == "normal" and values["resumable"] == "no"
    assert values["created_at"] == activity.created_at.isoformat() and values["params"] == {}
    assert json.loads(json.dumps(values)) == values
