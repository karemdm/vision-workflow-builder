"""The terminal-state hook: an event sink that tells the orchestrator when an activity ends.

``OrchestratingEventSink`` decorates the event sink of the activity runner (the web layer's
``EventBroker``). Every event reaches the inner sink unchanged; ``activity.done``, ``activity.failed``,
``activity.cancelled`` and ``activity.interrupted`` are also handed to the orchestrator as a
``TerminalEvent`` (docs/design/13-slice1-contracts.md §4). The handler only enqueues: no database work
happens on the runner thread that publishes. ``activities/`` is unchanged.
"""

import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from types import MappingProxyType
from typing import Any

from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.activities.runner import CANCELLED, DONE, FAILED, INTERRUPTED, EventSink

TERMINAL_EVENT_STATUSES: Mapping[str, ActivityStatus] = MappingProxyType(
    {
        DONE: ActivityStatus.DONE,
        FAILED: ActivityStatus.FAILED,
        CANCELLED: ActivityStatus.CANCELLED,
        INTERRUPTED: ActivityStatus.INTERRUPTED,
    }
)
"""Activity status reached by each event type the orchestrator is told about."""


@dataclass(frozen=True)
class TerminalEvent:
    """The end of one activity, as the orchestrator receives it.

    Attributes:
        activity_id: The activity that ended.
        status: Its final status (``interrupted`` included).
        payload: The event data: the activity as JSON values (``activity_to_dict``).
    """

    activity_id: str
    status: ActivityStatus
    payload: Mapping[str, Any]


TerminalHandler = Callable[[TerminalEvent], object]
"""Receives terminal events; it must return quickly (the orchestrator only enqueues)."""


class OrchestratingEventSink:
    """Forwards every event to an inner sink and hands terminal activity events to a handler."""

    def __init__(self, inner: EventSink, handler: TerminalHandler | None = None) -> None:
        """Wrap a sink.

        Args:
            inner: The sink every event reaches unchanged (the broker).
            handler: Receives terminal events; ``attach`` sets it later when it is built after the sink.
        """
        self._inner = inner
        self._handler = handler
        self._lock = threading.Lock()

    @property
    def inner(self) -> EventSink:
        """Return the wrapped sink.

        Returns:
            The sink every event reaches.
        """
        return self._inner

    def attach(self, handler: TerminalHandler | None) -> None:
        """Set, replace or remove the handler of terminal events.

        Args:
            handler: The new handler, or ``None`` to stop handing events on.
        """
        with self._lock:
            self._handler = handler

    def publish(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> object:
        """Publish an event to the inner sink, then hand it on when it ends an activity.

        Args:
            event_type: Event type.
            data: JSON-serialisable payload.
            activity_id: Activity the event belongs to.

        Returns:
            What the inner sink returned.
        """
        try:
            return self._inner.publish(event_type, data, activity_id)
        finally:
            status = TERMINAL_EVENT_STATUSES.get(event_type)
            with self._lock:
                handler = self._handler
            if status is not None and activity_id is not None and handler is not None:
                handler(TerminalEvent(activity_id, status, dict(data)))
