"""Tests for vision_workflow_builder.orchestration.event_sink."""

from typing import Any

import pytest

from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.activities.runner import EVENT_TYPES
from vision_workflow_builder.orchestration.event_sink import (
    TERMINAL_EVENT_STATUSES,
    UPDATE_EVENT_TYPES,
    ActivityUpdate,
    OrchestratingEventSink,
    TerminalEvent,
)


class RecordingSink:
    """An inner sink that records events, or fails when asked to."""

    def __init__(self, fail: bool = False) -> None:
        """Start empty.

        Args:
            fail: Raise on every publish.
        """
        self.events: list[tuple[str, dict[str, Any], str | None]] = []
        self.fail = fail

    def publish(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> object:
        """Record an event.

        Args:
            event_type: Event type.
            data: Payload.
            activity_id: Activity id.

        Returns:
            The number of events recorded.

        Raises:
            RuntimeError: When the sink was built to fail.
        """
        if self.fail:
            raise RuntimeError("broker closed")
        self.events.append((event_type, data, activity_id))
        return len(self.events)


def test_every_event_is_forwarded_and_terminal_ones_are_handed_on() -> None:
    """Each event reaches the inner sink unchanged; only the four ends reach the handler, once each."""
    inner = RecordingSink()
    handed: list[TerminalEvent] = []
    sink = OrchestratingEventSink(inner, handed.append)
    results = [sink.publish(event_type, {"id": "a"}, "a") for event_type in EVENT_TYPES]
    assert results == list(range(1, len(EVENT_TYPES) + 1))
    assert [event[0] for event in inner.events] == list(EVENT_TYPES)
    assert sink.inner is inner
    assert {event.status for event in handed} == set(TERMINAL_EVENT_STATUSES.values())
    assert len(handed) == len(TERMINAL_EVENT_STATUSES)
    assert handed[0].activity_id == "a" and handed[0].payload == {"id": "a"}


def test_events_without_activity_or_handler_are_only_forwarded() -> None:
    """No handler, or no activity id, means nothing is handed on; attach can set and remove it."""
    inner = RecordingSink()
    handed: list[TerminalEvent] = []
    sink = OrchestratingEventSink(inner)
    sink.publish("activity.done", {}, "a")
    sink.attach(handed.append)
    sink.publish("activity.done", {})
    sink.publish("activity.failed", {}, "b")
    sink.attach(None)
    sink.publish("activity.cancelled", {}, "c")
    assert [event.activity_id for event in handed] == ["b"]
    assert handed[0].status is ActivityStatus.FAILED
    assert len(inner.events) == 4


def test_a_failing_inner_sink_still_hands_the_end_on() -> None:
    """The orchestrator hears an end even when the broker refuses the event."""
    handed: list[TerminalEvent] = []
    sink = OrchestratingEventSink(RecordingSink(fail=True), handed.append)
    with pytest.raises(RuntimeError):
        sink.publish("activity.interrupted", {}, "a")
    assert [event.status for event in handed] == [ActivityStatus.INTERRUPTED]


def test_starts_and_progress_reach_the_update_handler() -> None:
    """Starts and progress of an activity reach the update handler; ends and unlinked events do not."""
    updates: list[ActivityUpdate] = []
    sink = OrchestratingEventSink(RecordingSink(), updates=updates.append)
    for event_type in EVENT_TYPES:
        sink.publish(event_type, {"progress": 0.5}, "a")
    sink.publish("activity.progress", {}, None)
    sink.attach_updates(None)
    sink.publish("activity.started", {}, "b")
    assert len(updates) == len(UPDATE_EVENT_TYPES)
    assert updates[0] == ActivityUpdate("a", {"progress": 0.5})
