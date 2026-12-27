"""Tests for vision_workflow_builder.web.broker."""

from vision_workflow_builder.orchestration.live_events import BLOCK_RUN_UPDATED, PIPELINE_RUN_UPDATED
from vision_workflow_builder.web.broker import PROGRESS_EVENT_TYPE, EventBroker, coalescing_key, format_sse
from vision_workflow_builder.web.events import parse_last_event_id


class FakeClock:
    """Manual monotonic clock."""

    def __init__(self) -> None:
        """Start at zero."""
        self.now = 0.0

    def __call__(self) -> float:
        """Return the current fake time.

        Returns:
            Seconds.
        """
        return self.now


def test_ids_are_monotonic_and_replay_after_id() -> None:
    """Events get increasing ids and replay returns only newer ones."""
    broker = EventBroker()
    for number in range(3):
        broker.publish("data.changed", {"n": number})
    events, gap = broker.events_after(1)
    assert [event.id for event in events] == [2, 3]
    assert gap is False
    assert broker.latest_id() == 3


def test_ring_buffer_reports_gap() -> None:
    """When old events were dropped the replay reports a gap."""
    broker = EventBroker(capacity=2)
    for number in range(5):
        broker.publish("x", {"n": number})
    events, gap = broker.events_after(1)
    assert [event.id for event in events] == [4, 5]
    assert gap is True


def test_progress_is_coalesced_per_activity() -> None:
    """At most two progress events per second per activity; the last value is kept."""
    clock = FakeClock()
    broker = EventBroker(clock=clock)
    assert broker.publish(PROGRESS_EVENT_TYPE, {"p": 1}, "a1") is not None
    assert broker.publish(PROGRESS_EVENT_TYPE, {"p": 2}, "a1") is None
    assert broker.publish(PROGRESS_EVENT_TYPE, {"p": 3}, "a1") is None
    assert broker.publish(PROGRESS_EVENT_TYPE, {"p": 9}, "a2") is not None
    assert broker.flush_due() == []
    clock.now = 0.6
    flushed = broker.flush_due()
    assert [event.data["p"] for event in flushed] == [3]
    assert broker.publish(PROGRESS_EVENT_TYPE, {"p": 4}, "a1") is None
    clock.now = 2.0
    assert broker.publish(PROGRESS_EVENT_TYPE, {"p": 5}, "a1") is not None


def test_block_run_updates_are_coalesced_per_block_run() -> None:
    """``block_run.updated`` keeps two per second per ``block_run_id``; the held one is the latest state."""
    clock = FakeClock()
    broker = EventBroker(clock=clock)
    assert broker.publish(BLOCK_RUN_UPDATED, {"block_run_id": "b1", "state": "running"}) is not None
    assert broker.publish(BLOCK_RUN_UPDATED, {"block_run_id": "b1", "state": "done"}) is None
    assert broker.publish(BLOCK_RUN_UPDATED, {"block_run_id": "b2", "state": "running"}) is not None
    assert broker.publish(PIPELINE_RUN_UPDATED, {"pipeline_run_id": "r1", "state": "done"}) is not None
    clock.now = 0.5
    assert [event.data["state"] for event in broker.flush_due()] == ["done"]
    assert coalescing_key(BLOCK_RUN_UPDATED, {}, None) is None
    assert coalescing_key(PROGRESS_EVENT_TYPE, {"block_run_id": "b1"}, "a1") == "a1"


def test_terminal_event_releases_held_progress() -> None:
    """A non-progress event of the activity first emits the held-back progress."""
    clock = FakeClock()
    broker = EventBroker(clock=clock)
    broker.publish(PROGRESS_EVENT_TYPE, {"p": 1}, "a1")
    broker.publish(PROGRESS_EVENT_TYPE, {"p": 100}, "a1")
    broker.publish("activity.done", {}, "a1")
    events, _ = broker.events_after(0)
    assert [(event.type, event.data) for event in events] == [
        (PROGRESS_EVENT_TYPE, {"p": 1}),
        (PROGRESS_EVENT_TYPE, {"p": 100}),
        ("activity.done", {}),
    ]


def test_format_and_parse() -> None:
    """Frames carry id, event and data; the header parser tolerates bad values."""
    broker = EventBroker()
    event = broker.publish("data.changed", {"k": 1}, "a1")
    assert event is not None
    frame = format_sse(event)
    assert frame.startswith("id: 1\nevent: data.changed\ndata: ")
    assert frame.endswith("\n\n")
    assert parse_last_event_id("7") == 7
    assert parse_last_event_id("abc") is None
    assert parse_last_event_id(None) is None


def test_idle_activities_are_forgotten() -> None:
    """Per-activity bookkeeping is dropped once nothing is held back and the interval has passed."""
    clock = FakeClock()
    broker = EventBroker(clock=clock)
    for number in range(50):
        broker.publish(PROGRESS_EVENT_TYPE, {"p": number}, f"a{number}")
    clock.now = 1.0
    broker.flush_due()
    assert broker._state.last_emit == {}
    assert broker.publish(PROGRESS_EVENT_TYPE, {"p": 1}, "a1") is not None
