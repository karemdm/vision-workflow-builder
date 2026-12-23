"""Activity persistence interface and a thread-safe in-memory implementation."""

import copy
import threading
from collections.abc import Collection
from datetime import datetime
from typing import Protocol

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.models import Activity, ActivityStatus


class ActivityStore(Protocol):
    """Persistence of activity records; implementations return copies, never shared objects."""

    def add(self, activity: Activity) -> None:
        """Store a new activity.

        Args:
            activity: Activity to store.

        Raises:
            ActivityError: With ``DUPLICATE_ID`` when the identifier is already used.
        """
        ...

    def get(self, activity_id: str) -> Activity:
        """Read an activity.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            A copy of the stored activity.

        Raises:
            ActivityError: With ``NOT_FOUND`` when the activity does not exist.
        """
        ...

    def update(self, activity: Activity) -> None:
        """Replace a stored activity.

        Args:
            activity: New version of the activity (matched by identifier).

        Raises:
            ActivityError: With ``NOT_FOUND`` when the activity does not exist.
        """
        ...

    def list_activities(
        self, *, queue: str | None = None, statuses: Collection[ActivityStatus] | None = None
    ) -> list[Activity]:
        """List activities, optionally filtered.

        Args:
            queue: Only activities of this queue when given.
            statuses: Only activities in one of these states when given.

        Returns:
            Copies of the matching activities, oldest first.
        """
        ...


class InMemoryActivityStore:
    """Activity store kept in memory, safe to use from several threads."""

    def __init__(self) -> None:
        """Create an empty store."""
        self._lock = threading.Lock()
        self._activities: dict[str, Activity] = {}

    def add(self, activity: Activity) -> None:
        """Store a new activity.

        Args:
            activity: Activity to store.

        Raises:
            ActivityError: With ``DUPLICATE_ID`` when the identifier is already used.
        """
        with self._lock:
            if activity.id in self._activities:
                raise ActivityError(ActivityErrorCode.DUPLICATE_ID, f"activity {activity.id} already exists")
            self._activities[activity.id] = copy.deepcopy(activity)

    def get(self, activity_id: str) -> Activity:
        """Read an activity.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            A copy of the stored activity.

        Raises:
            ActivityError: With ``NOT_FOUND`` when the activity does not exist.
        """
        with self._lock:
            stored = self._activities.get(activity_id)
            if stored is None:
                raise ActivityError(ActivityErrorCode.NOT_FOUND, f"activity {activity_id} does not exist")
            return copy.deepcopy(stored)

    def update(self, activity: Activity) -> None:
        """Replace a stored activity.

        Args:
            activity: New version of the activity (matched by identifier).

        Raises:
            ActivityError: With ``NOT_FOUND`` when the activity does not exist.
        """
        with self._lock:
            if activity.id not in self._activities:
                raise ActivityError(ActivityErrorCode.NOT_FOUND, f"activity {activity.id} does not exist")
            self._activities[activity.id] = copy.deepcopy(activity)

    def list_activities(
        self, *, queue: str | None = None, statuses: Collection[ActivityStatus] | None = None
    ) -> list[Activity]:
        """List activities, optionally filtered.

        Args:
            queue: Only activities of this queue when given.
            statuses: Only activities in one of these states when given.

        Returns:
            Copies of the matching activities, oldest first.
        """
        with self._lock:
            matching = [
                copy.deepcopy(activity)
                for activity in self._activities.values()
                if (queue is None or activity.queue == queue)
                and (statuses is None or activity.status in statuses)
            ]
        return sorted(matching, key=creation_order)


def creation_order(activity: Activity) -> tuple[datetime, str]:
    """Sort key that orders activities by creation time, then identifier.

    Args:
        activity: Activity to sort.

    Returns:
        The key tuple.
    """
    return (activity.created_at, activity.id)
