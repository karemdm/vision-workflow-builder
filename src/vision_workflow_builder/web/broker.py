"""In-memory event log (ring buffer) with progress coalescing, used by the SSE endpoint."""

import json
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

PROGRESS_EVENT_TYPE = "activity.progress"
BUFFER_SIZE = 1000
MIN_PROGRESS_INTERVAL_SECONDS = 0.5


@dataclass(frozen=True)
class Event:
    """One event of the log.

    Attributes:
        id: Monotonic identifier (starts at 1).
        type: Event type such as ``activity.progress``.
        data: JSON-serialisable payload.
        activity_id: Activity the event belongs to, if any.
        ts: Unix time of emission.
    """

    id: int
    type: str
    data: dict[str, Any]
    activity_id: str | None
    ts: float


@dataclass
class _Pending:
    """Latest progress event held back by coalescing."""

    data: dict[str, Any]


@dataclass
class _State:
    """Mutable broker state guarded by a lock."""

    next_id: int = 1
    buffer: deque[Event] = field(default_factory=deque)
    last_emit: dict[str, float] = field(default_factory=dict)
    pending: dict[str, _Pending] = field(default_factory=dict)
    closed: bool = False


def format_sse(event: Event) -> str:
    """Render an event as an SSE frame.

    Args:
        event: The event.

    Returns:
        Text with ``id``, ``event`` and ``data`` lines and a blank line.
    """
    payload = json.dumps({"activity_id": event.activity_id, "ts": event.ts, "data": event.data})
    return f"id: {event.id}\nevent: {event.type}\ndata: {payload}\n\n"


class EventBroker:
    """Thread-safe event log kept in a ring buffer.

    Progress events of an activity are coalesced to at most two per second; the latest held-back
    one is emitted by ``flush_due`` (the streams call it periodically).
    """

    def __init__(
        self,
        capacity: int = BUFFER_SIZE,
        min_progress_interval: float = MIN_PROGRESS_INTERVAL_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        """Create a broker.

        Args:
            capacity: Number of events kept for replay.
            min_progress_interval: Minimum seconds between progress events of one activity.
            clock: Monotonic clock, replaceable in tests.
        """
        self._capacity = capacity
        self._interval = min_progress_interval
        self._clock = clock
        self._lock = threading.Lock()
        self._state = _State(buffer=deque(maxlen=capacity))

    def _append(self, event_type: str, data: dict[str, Any], activity_id: str | None) -> Event:
        """Append an event; the caller holds the lock.

        Args:
            event_type: Event type.
            data: Payload.
            activity_id: Related activity.

        Returns:
            The stored event.
        """
        event = Event(self._state.next_id, event_type, data, activity_id, time.time())
        self._state.next_id += 1
        self._state.buffer.append(event)
        if activity_id is not None:
            self._state.last_emit[activity_id] = self._clock()
        return event

    def publish(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> Event | None:
        """Publish an event.

        Progress events with an ``activity_id`` are coalesced: when one was emitted less than the
        minimum interval ago, the new one is held back (replacing an older held-back one) and
        ``None`` is returned. Any other event of an activity first releases its held-back progress.

        Args:
            event_type: Event type.
            data: JSON-serialisable payload.
            activity_id: Activity the event belongs to.

        Returns:
            The stored event, or ``None`` when it was coalesced.
        """
        with self._lock:
            if activity_id is not None:
                held = self._state.pending.pop(activity_id, None)
                last = self._state.last_emit.get(activity_id)
                recent = last is not None and self._clock() - last < self._interval
                if event_type == PROGRESS_EVENT_TYPE and recent:
                    self._state.pending[activity_id] = _Pending(data)
                    return None
                if held is not None and event_type != PROGRESS_EVENT_TYPE:
                    self._append(PROGRESS_EVENT_TYPE, held.data, activity_id)
            return self._append(event_type, data, activity_id)

    def flush_due(self) -> list[Event]:
        """Emit held-back progress events whose interval has elapsed.

        Activities with nothing held back and no recent event are forgotten, so the per-activity
        bookkeeping does not grow over the life of the server.

        Returns:
            The events emitted.
        """
        emitted: list[Event] = []
        with self._lock:
            now = self._clock()
            for activity_id in list(self._state.pending):
                last = self._state.last_emit.get(activity_id, 0.0)
                if now - last >= self._interval:
                    held = self._state.pending.pop(activity_id)
                    emitted.append(self._append(PROGRESS_EVENT_TYPE, held.data, activity_id))
            for activity_id, last in list(self._state.last_emit.items()):
                if activity_id not in self._state.pending and now - last >= self._interval:
                    del self._state.last_emit[activity_id]
        return emitted

    def latest_id(self) -> int:
        """Return the id of the newest event.

        Returns:
            The id, ``0`` when no event was published.
        """
        with self._lock:
            return self._state.next_id - 1

    def events_after(self, last_id: int) -> tuple[list[Event], bool]:
        """Return the events newer than an id.

        Args:
            last_id: Last id the client has seen.

        Returns:
            The events in order, and whether older events were already dropped from the buffer
            (the client missed some and must resynchronise).
        """
        with self._lock:
            buffer = self._state.buffer
            gap = bool(buffer) and buffer[0].id > last_id + 1
            return [event for event in buffer if event.id > last_id], gap

    @property
    def closed(self) -> bool:
        """Whether the broker was closed.

        Returns:
            ``True`` after ``close``.
        """
        with self._lock:
            return self._state.closed

    def close(self) -> None:
        """Close the broker; open streams finish after sending what is pending."""
        with self._lock:
            self._state.closed = True
