"""Tests for vision_workflow_builder.web.events."""

import asyncio

from fastapi.testclient import TestClient

from vision_workflow_builder.core.config import Settings
from vision_workflow_builder.web.app import create_app
from vision_workflow_builder.web.broker import PROGRESS_EVENT_TYPE, EventBroker
from vision_workflow_builder.web.events import (
    stream_events,
)


def collect(broker: EventBroker, last_id: int | None, **options: float) -> list[str]:
    """Run a stream until the closed broker ends it.

    Args:
        broker: Broker to read (it must be closed).
        last_id: Last seen id.
        **options: Stream timing options.

    Returns:
        The frames.
    """

    async def run() -> list[str]:
        return [frame async for frame in stream_events(broker, last_id, **options)]

    return asyncio.run(run())


def test_stream_replays_after_reconnect() -> None:
    """A reconnecting client receives only what it missed."""
    broker = EventBroker()
    for number in range(4):
        broker.publish("data.changed", {"n": number})
    broker.close()
    frames = collect(broker, 2, poll=0.001)
    assert [frame.split("\n", 1)[0] for frame in frames] == ["id: 3", "id: 4"]


def test_stream_without_id_starts_at_end_and_sends_keep_alive() -> None:
    """A new client skips history and receives keep-alive comments while idle."""
    broker = EventBroker()
    broker.publish("old", {})

    async def run() -> list[str]:
        frames: list[str] = []
        async for frame in stream_events(broker, None, keep_alive=0.003, poll=0.001):
            frames.append(frame)
            if len(frames) == 2:
                broker.close()
        return frames

    assert asyncio.run(run()) == [": keep-alive\n\n", ": keep-alive\n\n"]


def test_stream_signals_resync_on_gap() -> None:
    """A client that missed dropped events is told to resynchronise."""
    broker = EventBroker(capacity=2)
    for number in range(5):
        broker.publish("x", {"n": number})
    broker.close()
    frames = collect(broker, 1, poll=0.001)
    assert frames[0].startswith("event: resync")
    assert len(frames) == 3


def test_stream_flushes_held_progress() -> None:
    """Held-back progress is delivered by the stream once the interval passed."""
    broker = EventBroker(min_progress_interval=0.0)
    broker.publish(PROGRESS_EVENT_TYPE, {"p": 1}, "a1")
    broker.close()
    assert len(collect(broker, 0, poll=0.001)) == 1


def test_events_endpoint_replays_with_last_event_id() -> None:
    """GET /events streams the missed events when Last-Event-ID is sent."""
    app = create_app(Settings())
    client = TestClient(app, base_url="http://localhost")
    broker: EventBroker = app.state.events
    for number in range(3):
        broker.publish("data.changed", {"n": number})
    broker.close()
    response = client.get("/api/v1/events", headers={"Last-Event-ID": "1"})
    assert response.headers["content-type"].startswith("text/event-stream")
    assert response.text.count("event: data.changed") == 2
    assert "id: 1\n" not in response.text


def test_stream_resyncs_when_client_id_is_ahead() -> None:
    """After a server restart the ids start over; a client ahead of them is told to resynchronise."""
    broker = EventBroker()
    broker.publish("x", {"n": 1})
    broker.close()
    frames = collect(broker, 500, poll=0.001)
    assert frames == ["event: resync\ndata: {}\n\n"]
