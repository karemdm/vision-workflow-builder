"""Activity scheduler: submit, order, dependencies, cancel, lifecycle and restart recovery.

The scheduler decides *what* may run; starting worker processes is the launcher's job.
"""

import threading
from collections.abc import Callable, Collection, Sequence
from datetime import datetime
from typing import Any

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.models import (
    Activity,
    ActivityPriority,
    ActivityStatus,
    ResumeLevel,
    new_activity_id,
    utc_now,
)
from vision_workflow_builder.activities.queues import (
    ActivityNeeds,
    parse_gpu_index,
    queue_spec,
    select_queue,
)
from vision_workflow_builder.activities.store import ActivityStore

UNFINISHED_STATUSES = frozenset({ActivityStatus.WAITING, ActivityStatus.RUNNING})
CANCELLABLE_IDLE_STATUSES = frozenset({ActivityStatus.WAITING, ActivityStatus.INTERRUPTED})
RESUMABLE_STATUSES = frozenset({ActivityStatus.INTERRUPTED, ActivityStatus.CANCELLED})
BLOCKED_DEPENDENCY_STATUSES = frozenset({ActivityStatus.FAILED, ActivityStatus.CANCELLED})
INTERRUPTED_MESSAGE = "Interrupted by a restart"


def run_order(activity: Activity) -> tuple[int, int, datetime, str]:
    """Sort key of waiting activities: priority, then position, then age.

    Args:
        activity: Activity to sort.

    Returns:
        The key tuple; smaller runs first.
    """
    return (activity.priority.rank, activity.position, activity.created_at, activity.id)


def position_order(activity: Activity) -> tuple[int, datetime, str]:
    """Sort key of activities by their position in the queue.

    Args:
        activity: Activity to sort.

    Returns:
        The key tuple.
    """
    return (activity.position, activity.created_at, activity.id)


def check_dependency_order(ordered: Sequence[Activity]) -> None:
    """Refuse an order where an activity comes before the activity it waits for.

    Args:
        ordered: Waiting activities of one queue in their new order.

    Raises:
        ActivityError: With ``DEPENDENCY_ORDER`` when a dependent comes first.
    """
    index = {activity.id: number for number, activity in enumerate(ordered)}
    for activity in ordered:
        if activity.after in index and index[activity.after] > index[activity.id]:
            raise ActivityError(
                ActivityErrorCode.DEPENDENCY_ORDER,
                f"activity {activity.id} must stay after activity {activity.after}, which it waits for",
            )


class Scheduler:
    """Thread-safe scheduler on top of an activity store."""

    def __init__(
        self,
        store: ActivityStore,
        *,
        gpu_indices: Sequence[int] = (),
        clock: Callable[[], datetime] = utc_now,
        id_factory: Callable[[], str] = new_activity_id,
    ) -> None:
        """Create the scheduler.

        Args:
            store: Where activities are kept.
            gpu_indices: Indices of the GPUs available now (detected by the caller).
            clock: Returns the current UTC time.
            id_factory: Creates new activity identifiers.
        """
        self._store = store
        self._gpu_indices = tuple(sorted(set(gpu_indices)))
        self._clock = clock
        self._id_factory = id_factory
        self._lock = threading.RLock()

    @property
    def gpu_indices(self) -> tuple[int, ...]:
        """Return the indices of the GPUs the scheduler may assign.

        Returns:
            Sorted GPU indices.
        """
        return self._gpu_indices

    def get(self, activity_id: str) -> Activity:
        """Read an activity.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The activity.
        """
        return self._store.get(activity_id)

    def list_activities(
        self, *, queue: str | None = None, statuses: Collection[ActivityStatus] | None = None
    ) -> list[Activity]:
        """List activities, optionally filtered.

        Args:
            queue: Only activities of this queue when given.
            statuses: Only activities in one of these states when given.

        Returns:
            The matching activities, oldest first.
        """
        return self._store.list_activities(queue=queue, statuses=statuses)

    def submit(
        self,
        kind: str,
        needs: ActivityNeeds,
        *,
        project_id: str | None = None,
        priority: ActivityPriority = ActivityPriority.NORMAL,
        supports_gpu: bool = False,
        after: str | None = None,
        resumable: ResumeLevel = ResumeLevel.NO,
        params: dict[str, Any] | None = None,
    ) -> Activity:
        """Queue a new activity; its queue is chosen now and never changes while waiting.

        Args:
            kind: What the activity does.
            needs: Main resource it needs.
            project_id: Project it belongs to, if any.
            priority: Scheduling priority.
            supports_gpu: Whether it can run on a GPU.
            after: Identifier of an activity that must finish first.
            resumable: How much progress survives an interruption.
            params: Parameters passed to the worker.

        Returns:
            The new waiting activity.

        Raises:
            ActivityError: With ``UNKNOWN_DEPENDENCY`` or ``DEPENDENCY_FAILED`` for a bad ``after``.
        """
        with self._lock:
            if after is not None:
                self._check_dependency(after)
            queue = select_queue(
                needs, supports_gpu=supports_gpu, gpu_indices=self._gpu_indices, gpu_load=self._gpu_load()
            )
            now = self._clock()
            activity = Activity(
                id=self._id_factory(),
                kind=kind,
                project_id=project_id,
                queue=queue,
                priority=priority,
                position=self._next_position(queue),
                status=ActivityStatus.WAITING,
                created_at=now,
                updated_at=now,
                after=after,
                resumable=resumable,
                params=dict(params or {}),
            )
            self._store.add(activity)
            return activity

    def cancel(self, activity_id: str) -> Activity:
        """Cancel an activity.

        Waiting and interrupted activities become cancelled at once (with every activity that waits
        for them); a running activity is only flagged, and the launcher stops its worker.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The updated activity.

        Raises:
            ActivityError: With ``INVALID_TRANSITION`` when the activity already finished.
        """
        with self._lock:
            activity = self._store.get(activity_id)
            if activity.status is ActivityStatus.RUNNING:
                activity.cancel_requested = True
                return self._save(activity)
            self._require(activity, CANCELLABLE_IDLE_STATUSES, "cancel")
            activity.status = ActivityStatus.CANCELLED
            saved = self._save(activity)
            self._cancel_dependents(activity_id)
            return saved

    def move(self, activity_id: str, new_position: int, *, queue: str | None = None) -> Activity:
        """Move a waiting activity to another place among the waiting activities of its queue.

        Args:
            activity_id: Identifier of the activity.
            new_position: Zero-based index in the queue's waiting list ordered by position; values
                past the end move it last.
            queue: Target queue when the request comes from a drag; must be the activity's queue.

        Returns:
            The moved activity.

        Raises:
            ActivityError: ``NOT_WAITING`` when it is not waiting, ``CROSS_QUEUE_MOVE`` for another
                queue, ``INVALID_VALUE`` for a negative position, ``DEPENDENCY_ORDER`` when the new
                order puts an activity before the one it waits for.
        """
        if new_position < 0:
            raise ActivityError(ActivityErrorCode.INVALID_VALUE, "position must be zero or more")
        with self._lock:
            activity = self._store.get(activity_id)
            if activity.status is not ActivityStatus.WAITING:
                raise ActivityError(ActivityErrorCode.NOT_WAITING, f"activity {activity_id} is not waiting")
            if queue is not None and queue != activity.queue:
                raise ActivityError(
                    ActivityErrorCode.CROSS_QUEUE_MOVE,
                    f"activity {activity_id} belongs to queue {activity.queue!r}, not {queue!r}",
                )
            waiting = sorted(self._waiting_in(activity.queue), key=position_order)
            slots = [item.position for item in waiting]
            ordered = [item for item in waiting if item.id != activity_id]
            ordered.insert(min(new_position, len(ordered)), activity)
            check_dependency_order(ordered)
            for item, slot in zip(ordered, slots, strict=True):
                if item.position != slot:
                    item.position = slot
                    self._save(item)
            return self._store.get(activity_id)

    def next_runnable(self) -> list[Activity]:
        """List the activities that may start now in every queue.

        Returns:
            Runnable activities, grouped by queue name and in run order within each queue.
        """
        with self._lock:
            queues = {
                activity.queue for activity in self._store.list_activities(statuses=UNFINISHED_STATUSES)
            }
            return [activity for queue in sorted(queues) for activity in self.next_runnable_in(queue)]

    def next_runnable_in(self, queue: str) -> list[Activity]:
        """List the activities that may start now in one queue.

        Honors priority, then position, then the queue's free slots; an activity whose dependency
        has not finished is skipped without blocking the others.

        Args:
            queue: Queue name.

        Returns:
            Runnable activities in run order.
        """
        with self._lock:
            spec = queue_spec(queue)
            running = self._store.list_activities(queue=queue, statuses=(ActivityStatus.RUNNING,))
            free = spec.concurrency - len(running)
            if free <= 0:
                return []
            candidates = sorted(self._waiting_in(queue), key=run_order)
            return [activity for activity in candidates if self._dependency_done(activity)][:free]

    def start(self, activity_id: str) -> Activity:
        """Mark a waiting activity as running.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The running activity.

        Raises:
            ActivityError: With ``INVALID_TRANSITION`` when it is not waiting or its dependency has
                not finished.
        """
        with self._lock:
            activity = self._store.get(activity_id)
            self._require(activity, (ActivityStatus.WAITING,), "start")
            if not self._dependency_done(activity):
                raise ActivityError(
                    ActivityErrorCode.INVALID_TRANSITION,
                    f"activity {activity_id} waits for activity {activity.after}",
                )
            activity.status = ActivityStatus.RUNNING
            return self._save(activity)

    def report_progress(self, activity_id: str, progress: float, message: str | None = None) -> Activity:
        """Record the progress of a running activity.

        Args:
            activity_id: Identifier of the activity.
            progress: Fraction done, from 0 to 1.
            message: New status message, or ``None`` to keep the current one.

        Returns:
            The updated activity.

        Raises:
            ActivityError: ``INVALID_VALUE`` for a progress outside 0..1, ``INVALID_TRANSITION`` when
                the activity is not running.
        """
        if not 0.0 <= progress <= 1.0:
            raise ActivityError(ActivityErrorCode.INVALID_VALUE, f"progress {progress} is outside 0..1")
        with self._lock:
            activity = self._store.get(activity_id)
            self._require(activity, (ActivityStatus.RUNNING,), "report progress of")
            activity.progress = progress
            if message is not None:
                activity.message = message
            return self._save(activity)

    def complete(self, activity_id: str, result: dict[str, Any] | None = None) -> Activity:
        """Mark a running activity as done.

        Args:
            activity_id: Identifier of the activity.
            result: Result payload.

        Returns:
            The finished activity.
        """
        with self._lock:
            activity = self._store.get(activity_id)
            self._require(activity, (ActivityStatus.RUNNING,), "complete")
            activity.status = ActivityStatus.DONE
            activity.progress = 1.0
            activity.result = result
            return self._save(activity)

    def fail(self, activity_id: str, error: dict[str, Any]) -> Activity:
        """Mark a running activity as failed and cancel the activities that wait for it.

        Args:
            activity_id: Identifier of the activity.
            error: Error payload (message and details).

        Returns:
            The failed activity.
        """
        return self._end_running(activity_id, ActivityStatus.FAILED, error)

    def confirm_cancelled(self, activity_id: str) -> Activity:
        """Mark a running activity as cancelled once its worker stopped.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The cancelled activity.
        """
        return self._end_running(activity_id, ActivityStatus.CANCELLED, None)

    def recover_after_restart(self) -> list[Activity]:
        """Turn activities left running by a previous process into interrupted ones.

        Waiting activities stay queued. Interrupted activities are never resumed automatically.

        Returns:
            The activities that became interrupted.
        """
        with self._lock:
            recovered: list[Activity] = []
            for activity in self._store.list_activities(statuses=(ActivityStatus.RUNNING,)):
                activity.status = ActivityStatus.INTERRUPTED
                activity.cancel_requested = False
                activity.message = INTERRUPTED_MESSAGE
                recovered.append(self._save(activity))
            return recovered

    def resume(self, activity_id: str) -> Activity:
        """Put an interrupted or cancelled activity back in its queue, at its former position.

        A cancelled activity can be resumed only when its kind keeps progress (``resumable`` is not
        ``NO``) and the activity it waits for, if any, did not fail or get cancelled.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The waiting activity.

        Raises:
            ActivityError: With ``INVALID_TRANSITION`` when the activity is not interrupted, or is
                not cancelled or not resumable; ``DEPENDENCY_FAILED`` when its dependency ended badly.
        """
        with self._lock:
            activity = self._store.get(activity_id)
            self._require(activity, RESUMABLE_STATUSES, "resume")
            if activity.status is ActivityStatus.CANCELLED:
                if activity.resumable is ResumeLevel.NO:
                    raise ActivityError(
                        ActivityErrorCode.INVALID_TRANSITION,
                        f"activity {activity_id} keeps no progress, so it cannot be resumed after a cancel",
                    )
                if activity.after is not None:
                    self._check_dependency(activity.after)
            activity.status = ActivityStatus.WAITING
            activity.cancel_requested = False
            activity.message = ""
            return self._save(activity)

    def discard(self, activity_id: str) -> Activity:
        """Give up an interrupted activity: it becomes cancelled, with the activities that wait for it.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The cancelled activity.

        Raises:
            ActivityError: With ``INVALID_TRANSITION`` when the activity is not interrupted.
        """
        with self._lock:
            activity = self._store.get(activity_id)
            self._require(activity, (ActivityStatus.INTERRUPTED,), "discard")
            return self.cancel(activity_id)

    def _end_running(
        self, activity_id: str, status: ActivityStatus, error: dict[str, Any] | None
    ) -> Activity:
        """Finish a running activity unsuccessfully and cancel its dependents.

        Args:
            activity_id: Identifier of the activity.
            status: ``FAILED`` or ``CANCELLED``.
            error: Error payload, if any.

        Returns:
            The finished activity.
        """
        with self._lock:
            activity = self._store.get(activity_id)
            self._require(activity, (ActivityStatus.RUNNING,), f"mark as {status}")
            activity.status = status
            activity.error = error
            saved = self._save(activity)
            self._cancel_dependents(activity_id)
            return saved

    def _cancel_dependents(self, activity_id: str) -> None:
        """Cancel, transitively, the idle activities that wait for an activity that will never finish.

        Args:
            activity_id: Identifier of the activity that failed or was cancelled.
        """
        pending = [activity_id]
        while pending:
            blocker = pending.pop()
            for dependent in self._store.list_activities(statuses=CANCELLABLE_IDLE_STATUSES):
                if dependent.after == blocker:
                    dependent.status = ActivityStatus.CANCELLED
                    dependent.message = f"Cancelled because activity {blocker} did not finish"
                    self._save(dependent)
                    pending.append(dependent.id)

    def _check_dependency(self, after: str) -> None:
        """Refuse a dependency that does not exist or can never finish.

        Args:
            after: Identifier of the activity to wait for.

        Raises:
            ActivityError: ``UNKNOWN_DEPENDENCY`` or ``DEPENDENCY_FAILED``.
        """
        try:
            dependency = self._store.get(after)
        except ActivityError as error:
            raise ActivityError(
                ActivityErrorCode.UNKNOWN_DEPENDENCY, f"activity {after} does not exist"
            ) from error
        if dependency.status in BLOCKED_DEPENDENCY_STATUSES:
            raise ActivityError(
                ActivityErrorCode.DEPENDENCY_FAILED, f"activity {after} ended as {dependency.status}"
            )

    def _dependency_done(self, activity: Activity) -> bool:
        """Tell whether the dependency of an activity is satisfied.

        Args:
            activity: Activity to check.

        Returns:
            ``True`` when it has no dependency or the dependency is done.
        """
        if activity.after is None:
            return True
        return self._store.get(activity.after).status is ActivityStatus.DONE

    def _waiting_in(self, queue: str) -> list[Activity]:
        """List the waiting activities of a queue.

        Args:
            queue: Queue name.

        Returns:
            The waiting activities, oldest first.
        """
        return self._store.list_activities(queue=queue, statuses=(ActivityStatus.WAITING,))

    def _next_position(self, queue: str) -> int:
        """Return the position after every activity ever placed in a queue.

        Args:
            queue: Queue name.

        Returns:
            One more than the highest position used, or zero for an empty queue.
        """
        positions = [activity.position for activity in self._store.list_activities(queue=queue)]
        return max(positions, default=-1) + 1

    def _gpu_load(self) -> dict[int, int]:
        """Count unfinished activities per GPU.

        Returns:
            GPU index mapped to the number of waiting or running activities in its queue.
        """
        load: dict[int, int] = {}
        for activity in self._store.list_activities(statuses=UNFINISHED_STATUSES):
            index = parse_gpu_index(activity.queue)
            if index is not None:
                load[index] = load.get(index, 0) + 1
        return load

    def _save(self, activity: Activity) -> Activity:
        """Stamp an activity with the current time and store it.

        Args:
            activity: Changed activity.

        Returns:
            The same activity, as stored.
        """
        activity.updated_at = self._clock()
        self._store.update(activity)
        return activity

    @staticmethod
    def _require(activity: Activity, allowed: Collection[ActivityStatus], action: str) -> None:
        """Refuse an operation that is not allowed in the activity's current state.

        Args:
            activity: Activity to check.
            allowed: States in which the operation is allowed.
            action: Verb used in the error message.

        Raises:
            ActivityError: With ``INVALID_TRANSITION`` when the state is not allowed.
        """
        if activity.status not in allowed:
            raise ActivityError(
                ActivityErrorCode.INVALID_TRANSITION,
                f"cannot {action} activity {activity.id} while it is {activity.status}",
            )
