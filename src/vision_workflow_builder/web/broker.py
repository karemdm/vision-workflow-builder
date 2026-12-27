"""In-memory event log (ring buffer) with coalescing, used by the SSE endpoint.

Two event types are coalesced, each by its own key (docs/design/13-slice1-contracts.md §7.3):
``activity.progress`` by activity id and ``block_run.updated`` by ``block_run_id``. Within the
interval the latest held-back event of a key replaces the older one and is emitted by ``flush_due``.
"""

import json
import threading
import time
from collections import deque
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Any

from vision_workflow_builder.orchestration.live_events import BLOCK_RUN_UPDATED

PROGRESS_EVENT_TYPE = "activity.progress"
COALESCED_DATA_KEYS: Mapping[str, str] = {BLOCK_RUN_UPDATED: "block_run_id"}
"""Event types coalesced by a payload field instead of the activity id, with that field."""
COALESCED_TYPES = frozenset({PROGRESS_EVENT_TYPE, *COALESCED_DATA_KEYS})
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
    """Latest event of a coalescing key held back by coalescing."""

    type: str
    data: dict[str, Any]
    activity_id: str | None


@dataclass
class _State:
    """Mutable broker state guarded by a lock."""

    next_id: int = 1
    buffer: deque[Event] = field(default_factory=deque)
    last_emit: dict[str, float] = field(default_factory=dict)
    pending: dict[str, _Pending] = field(default_factory=dict)
    closed: bool = False


def coalescing_key(event_type: str, data: Mapping[str, Any], activity_id: str | None) -> str | None:
    """Give the key an event is coalesced and ordered under.

    Args:
        event_type: Event type.
        data: Payload.
        activity_id: Activity the event belongs to.

    Returns:
        ``block_run.updated:<block_run_id>`` for a block run update; else the activity id (``None``
        without one).
    """
    field_name = COALESCED_DATA_KEYS.get(event_type)
    if field_name is None:
        return activity_id
    value = data.get(field_name)
    return f"{event_type}:{value}" if isinstance(value, str) else None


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

    Progress events of an activity and updates of a block run are coalesced to at most two per
    second per key; the latest held-back one is emitted by ``flush_due`` (the streams call it
    periodically).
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
            min_progress_interval: Minimum seconds between coalesced events of one key.
            clock: Monotonic clock, replaceable in tests.
        """
        self._capacity = capacity
        self._interval = min_progress_interval
        self._clock = clock
        self._lock = threading.Lock()
        self._state = _State(buffer=deque(maxlen=capacity))

    def _append(
        self, event_type: str, data: dict[str, Any], activity_id: str | None, key: str | None
    ) -> Event:
        """Append an event; the caller holds the lock.

        Args:
            event_type: Event type.
            data: Payload.
            activity_id: Related activity.
            key: Its coalescing key, whose last emission time is recorded.

        Returns:
            The stored event.
        """
        event = Event(self._state.next_id, event_type, data, activity_id, time.time())
        self._state.next_id += 1
        self._state.buffer.append(event)
        if key is not None:
            self._state.last_emit[key] = self._clock()
        return event

    def publish(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> Event | None:
        """Publish an event.

        Coalesced types (``COALESCED_TYPES``) with a key are held back when an event of the same key
        was emitted less than the minimum interval ago (replacing an older held-back one) and
        ``None`` is returned. Any other event of a key first releases its held-back event.

        Args:
            event_type: Event type.
            data: JSON-serialisable payload.
            activity_id: Activity the event belongs to.

        Returns:
            The stored event, or ``None`` when it was coalesced.
        """
        key = coalescing_key(event_type, data, activity_id)
        with self._lock:
            if key is not None:
                held = self._state.pending.pop(key, None)
                last = self._state.last_emit.get(key)
                recent = last is not None and self._clock() - last < self._interval
                if event_type in COALESCED_TYPES and recent:
                    self._state.pending[key] = _Pending(event_type, data, activity_id)
                    return None
                if held is not None and event_type != held.type:
                    self._append(held.type, held.data, held.activity_id, key)
            return self._append(event_type, data, activity_id, key)

    def flush_due(self) -> list[Event]:
        """Emit held-back events whose interval has elapsed.

        Keys with nothing held back and no recent event are forgotten, so the per-key bookkeeping
        does not grow over the life of the server.

        Returns:
            The events emitted.
        """
        emitted: list[Event] = []
        with self._lock:
            now = self._clock()
            for key in list(self._state.pending):
                last = self._state.last_emit.get(key, 0.0)
                if now - last >= self._interval:
                    held = self._state.pending.pop(key)
                    emitted.append(self._append(held.type, held.data, held.activity_id, key))
            for key, last in list(self._state.last_emit.items()):
                if key not in self._state.pending and now - last >= self._interval:
                    del self._state.last_emit[key]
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
