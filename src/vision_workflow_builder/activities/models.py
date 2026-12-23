"""Activity record and the enumerations that describe its state."""

import uuid
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any


class ActivityStatus(StrEnum):
    """Lifecycle state of an activity."""

    WAITING = "waiting"
    RUNNING = "running"
    DONE = "done"
    FAILED = "failed"
    CANCELLED = "cancelled"
    INTERRUPTED = "interrupted"


TERMINAL_STATUSES = frozenset({ActivityStatus.DONE, ActivityStatus.FAILED, ActivityStatus.CANCELLED})


class ActivityPriority(StrEnum):
    """Priority of an activity; interactive runs before normal, normal before background."""

    INTERACTIVE = "interactive"
    NORMAL = "normal"
    BACKGROUND = "background"

    @property
    def rank(self) -> int:
        """Return the ordering rank of the priority.

        Returns:
            A smaller number for a more urgent priority.
        """
        return PRIORITY_RANKS[self]


PRIORITY_RANKS: dict[ActivityPriority, int] = {
    ActivityPriority.INTERACTIVE: 0,
    ActivityPriority.NORMAL: 1,
    ActivityPriority.BACKGROUND: 2,
}


class ResumeLevel(StrEnum):
    """How much of an interrupted activity's progress survives a resume."""

    EXACT = "exact"
    EPOCH = "epoch"
    NO = "no"


def utc_now() -> datetime:
    """Return the current time in UTC.

    Returns:
        A timezone-aware UTC timestamp.
    """
    return datetime.now(UTC)


def new_activity_id() -> str:
    """Create a new random activity identifier.

    Returns:
        A 32-character hexadecimal identifier.
    """
    return uuid.uuid4().hex


@dataclass
class Activity:
    """A unit of processing work (training, import, prediction...) run by a worker in one queue.

    Attributes:
        id: Unique identifier.
        kind: What the activity does, e.g. ``"train"`` or ``"import"``.
        project_id: Project the activity belongs to, or ``None`` for global activities.
        queue: Queue chosen at submit time; never changes while waiting.
        priority: Scheduling priority.
        position: Order within the queue among activities of the same priority (smaller runs first).
        status: Lifecycle state.
        created_at: Submit time (UTC).
        updated_at: Time of the last change (UTC).
        progress: Fraction done, from 0 to 1.
        message: Latest human-readable status message.
        after: Identifier of the activity this one waits for, or ``None``.
        resumable: How much progress survives an interruption.
        cancel_requested: Whether a cancel was requested while the activity was running.
        result: Result payload of a finished activity.
        error: Error payload of a failed activity.
        params: Parameters passed to the worker in ``spec.json``.
    """

    id: str
    kind: str
    project_id: str | None
    queue: str
    priority: ActivityPriority
    position: int
    status: ActivityStatus
    created_at: datetime
    updated_at: datetime
    progress: float = 0.0
    message: str = ""
    after: str | None = None
    resumable: ResumeLevel = ResumeLevel.NO
    cancel_requested: bool = False
    result: dict[str, Any] | None = None
    error: dict[str, Any] | None = None
    params: dict[str, Any] = field(default_factory=dict)

    @property
    def is_terminal(self) -> bool:
        """Tell whether the activity reached a final state.

        Returns:
            ``True`` for done, failed and cancelled activities.
        """
        return self.status in TERMINAL_STATUSES


def activity_to_dict(activity: Activity) -> dict[str, Any]:
    """Convert an activity to JSON-safe values (events and API responses).

    Args:
        activity: Activity to convert.

    Returns:
        Every field, with enumerations as text and times in ISO 8601.
    """
    values = asdict(activity)
    values["priority"] = str(activity.priority)
    values["status"] = str(activity.status)
    values["resumable"] = str(activity.resumable)
    values["created_at"] = activity.created_at.isoformat()
    values["updated_at"] = activity.updated_at.isoformat()
    return values
