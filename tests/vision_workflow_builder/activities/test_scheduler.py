"""Tests for vision_workflow_builder.activities.scheduler."""

import itertools
from datetime import datetime, timedelta

import pytest

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.models import (
    Activity,
    ActivityPriority,
    ActivityStatus,
    ResumeLevel,
    utc_now,
)
from vision_workflow_builder.activities.queues import ActivityNeeds
from vision_workflow_builder.activities.scheduler import Scheduler
from vision_workflow_builder.activities.store import InMemoryActivityStore

COMPUTE = ActivityNeeds.COMPUTE


class SteppingClock:
    """Clock that advances one second per call."""

    def __init__(self) -> None:
        """Start at a fixed time."""
        self._start = utc_now()
        self._ticks = itertools.count()

    def __call__(self) -> datetime:
        """Return the next time.

        Returns:
            A timestamp one second after the previous one.
        """
        return self._start + timedelta(seconds=next(self._ticks))


class Counter:
    """Identifier factory returning ``a0``, ``a1``..."""

    def __init__(self) -> None:
        """Start at zero."""
        self._numbers = itertools.count()

    def __call__(self) -> str:
        """Return the next identifier.

        Returns:
            The identifier.
        """
        return f"a{next(self._numbers)}"


def make_scheduler(gpu_indices: tuple[int, ...] = ()) -> Scheduler:
    """Build a scheduler with deterministic clock and identifiers.

    Args:
        gpu_indices: Available GPUs.

    Returns:
        The scheduler.
    """
    return Scheduler(
        InMemoryActivityStore(), gpu_indices=gpu_indices, clock=SteppingClock(), id_factory=Counter()
    )


def expect_code(code: ActivityErrorCode, error: pytest.ExceptionInfo[ActivityError]) -> None:
    """Assert the code of a raised error.

    Args:
        code: Expected code.
        error: Captured error.
    """
    assert error.value.code is code


def ids(activities: list[Activity]) -> list[str]:
    """Return the identifiers of activities.

    Args:
        activities: Activities.

    Returns:
        Their identifiers.
    """
    return [activity.id for activity in activities]


def test_submit_creates_waiting_activity_in_selected_queue() -> None:
    """Submitting picks the queue and increasing positions."""
    scheduler = make_scheduler(gpu_indices=(0, 1))
    first = scheduler.submit("train", COMPUTE, project_id="p", supports_gpu=True, resumable=ResumeLevel.EXACT)
    second = scheduler.submit("train", COMPUTE, supports_gpu=True)
    third = scheduler.submit("train", COMPUTE, supports_gpu=True)
    assert first.status is ActivityStatus.WAITING
    assert first.project_id == "p" and first.resumable is ResumeLevel.EXACT
    assert (first.queue, second.queue, third.queue) == ("gpu:0", "gpu:1", "gpu:0")
    assert scheduler.gpu_indices == (0, 1)
    cpu = [scheduler.submit("thumbs", COMPUTE) for _ in range(2)]
    assert [item.position for item in cpu] == [0, 1]
    assert scheduler.get(first.id) == first


def test_queue_does_not_change_while_waiting() -> None:
    """The queue chosen at submit stays even if another GPU frees up."""
    scheduler = make_scheduler(gpu_indices=(0,))
    activity = scheduler.submit("train", COMPUTE, supports_gpu=True)
    scheduler.recover_after_restart()
    assert scheduler.get(activity.id).queue == "gpu:0"


def test_priority_then_position_then_concurrency() -> None:
    """Interactive runs first, then by position, limited by the queue's slots."""
    scheduler = make_scheduler()
    background = scheduler.submit("export", ActivityNeeds.LIGHT, priority=ActivityPriority.BACKGROUND)
    normal = scheduler.submit("thumbs", ActivityNeeds.LIGHT)
    interactive = scheduler.submit("predict", ActivityNeeds.LIGHT, priority=ActivityPriority.INTERACTIVE)
    assert ids(scheduler.next_runnable_in("light")) == [interactive.id, normal.id]
    scheduler.start(interactive.id)
    assert ids(scheduler.next_runnable_in("light")) == [normal.id]
    scheduler.start(normal.id)
    assert scheduler.next_runnable_in("light") == []
    scheduler.complete(normal.id, {"ok": True})
    assert ids(scheduler.next_runnable()) == [background.id]


def test_next_runnable_covers_every_queue() -> None:
    """Each queue contributes its own runnable activities."""
    scheduler = make_scheduler()
    io = scheduler.submit("import", ActivityNeeds.IO)
    net = scheduler.submit("download", ActivityNeeds.NET)
    cpu = scheduler.submit("train", COMPUTE)
    assert ids(scheduler.next_runnable()) == [cpu.id, io.id, net.id]


def test_dependency_blocks_until_done() -> None:
    """A dependent waits for its dependency without blocking the others."""
    scheduler = make_scheduler()
    first = scheduler.submit("import", ActivityNeeds.IO)
    dependent = scheduler.submit("train", COMPUTE, after=first.id, priority=ActivityPriority.INTERACTIVE)
    free = scheduler.submit("thumbs", COMPUTE)
    assert ids(scheduler.next_runnable_in("cpu")) == [free.id]
    with pytest.raises(ActivityError) as raised:
        scheduler.start(dependent.id)
    expect_code(ActivityErrorCode.INVALID_TRANSITION, raised)
    scheduler.start(first.id)
    scheduler.complete(first.id)
    assert ids(scheduler.next_runnable_in("cpu")) == [dependent.id]


def test_bad_dependencies_are_refused() -> None:
    """Unknown or failed dependencies are refused at submit."""
    scheduler = make_scheduler()
    with pytest.raises(ActivityError) as unknown:
        scheduler.submit("train", COMPUTE, after="missing")
    expect_code(ActivityErrorCode.UNKNOWN_DEPENDENCY, unknown)
    failed = scheduler.submit("import", ActivityNeeds.IO)
    scheduler.cancel(failed.id)
    with pytest.raises(ActivityError) as blocked:
        scheduler.submit("train", COMPUTE, after=failed.id)
    expect_code(ActivityErrorCode.DEPENDENCY_FAILED, blocked)


def test_failure_cancels_dependents_transitively() -> None:
    """When an activity fails, every activity that waits for it, directly or not, is cancelled."""
    scheduler = make_scheduler()
    root = scheduler.submit("import", ActivityNeeds.IO)
    child = scheduler.submit("train", COMPUTE, after=root.id)
    grandchild = scheduler.submit("export", ActivityNeeds.LIGHT, after=child.id)
    unrelated = scheduler.submit("thumbs", ActivityNeeds.LIGHT)
    scheduler.start(root.id)
    failed = scheduler.fail(root.id, {"message": "disk full"})
    assert failed.status is ActivityStatus.FAILED and failed.error == {"message": "disk full"}
    assert scheduler.get(child.id).status is ActivityStatus.CANCELLED
    assert scheduler.get(grandchild.id).status is ActivityStatus.CANCELLED
    assert root.id in scheduler.get(child.id).message
    assert scheduler.get(unrelated.id).status is ActivityStatus.WAITING


def test_cancel_waiting_running_and_finished() -> None:
    """Waiting is cancelled at once, running is flagged, finished is refused."""
    scheduler = make_scheduler()
    waiting = scheduler.submit("thumbs", ActivityNeeds.LIGHT)
    running = scheduler.submit("train", COMPUTE)
    assert scheduler.cancel(waiting.id).status is ActivityStatus.CANCELLED
    scheduler.start(running.id)
    flagged = scheduler.cancel(running.id)
    assert flagged.status is ActivityStatus.RUNNING and flagged.cancel_requested
    assert scheduler.confirm_cancelled(running.id).status is ActivityStatus.CANCELLED
    with pytest.raises(ActivityError) as raised:
        scheduler.cancel(running.id)
    expect_code(ActivityErrorCode.INVALID_TRANSITION, raised)


def test_move_reorders_waiting_activities() -> None:
    """Moving reorders within the queue, reusing the same position values."""
    scheduler = make_scheduler()
    first, second, third = (scheduler.submit("thumbs", COMPUTE) for _ in range(3))
    scheduler.move(third.id, 0)
    assert ids(scheduler.next_runnable_in("cpu")) == [third.id]
    scheduler.move(third.id, 99)
    positions = {item.id: scheduler.get(item.id).position for item in (first, second, third)}
    assert positions == {first.id: 0, second.id: 1, third.id: 2}
    scheduler.move(first.id, 1, queue="cpu")
    assert scheduler.get(second.id).position < scheduler.get(first.id).position


def test_move_refusals() -> None:
    """Running, cross-queue, negative and dependency-breaking moves are refused with codes."""
    scheduler = make_scheduler()
    running = scheduler.submit("train", COMPUTE)
    waiting = scheduler.submit("train", COMPUTE)
    dependent = scheduler.submit("export", COMPUTE, after=waiting.id)
    scheduler.start(running.id)
    cases = [
        (ActivityErrorCode.NOT_WAITING, running.id, 0, None),
        (ActivityErrorCode.CROSS_QUEUE_MOVE, waiting.id, 0, "gpu:0"),
        (ActivityErrorCode.INVALID_VALUE, waiting.id, -1, None),
        (ActivityErrorCode.DEPENDENCY_ORDER, dependent.id, 0, None),
    ]
    for code, activity_id, position, queue in cases:
        with pytest.raises(ActivityError) as raised:
            scheduler.move(activity_id, position, queue=queue)
        expect_code(code, raised)
    assert scheduler.get(dependent.id).position > scheduler.get(waiting.id).position


def test_progress_validation_and_updates() -> None:
    """Progress must be within 0..1 and only for running activities."""
    scheduler = make_scheduler()
    activity = scheduler.submit("train", COMPUTE)
    with pytest.raises(ActivityError) as not_running:
        scheduler.report_progress(activity.id, 0.5)
    expect_code(ActivityErrorCode.INVALID_TRANSITION, not_running)
    scheduler.start(activity.id)
    with pytest.raises(ActivityError) as out_of_range:
        scheduler.report_progress(activity.id, 1.5)
    expect_code(ActivityErrorCode.INVALID_VALUE, out_of_range)
    updated = scheduler.report_progress(activity.id, 0.25, "epoch 1")
    assert (updated.progress, updated.message) == (0.25, "epoch 1")
    assert scheduler.report_progress(activity.id, 0.5).message == "epoch 1"
    assert updated.updated_at > activity.updated_at
    done = scheduler.complete(activity.id, {"map": 0.5})
    assert (done.status, done.progress, done.result) == (ActivityStatus.DONE, 1.0, {"map": 0.5})


def test_restart_recovery_and_resume() -> None:
    """Running becomes interrupted, waiting stays queued; resume puts it back at its position."""
    scheduler = make_scheduler()
    running = scheduler.submit("train", COMPUTE, resumable=ResumeLevel.EPOCH)
    waiting = scheduler.submit("train", COMPUTE)
    scheduler.start(running.id)
    scheduler.cancel(running.id)
    recovered = scheduler.recover_after_restart()
    assert ids(recovered) == [running.id]
    interrupted = scheduler.get(running.id)
    assert interrupted.status is ActivityStatus.INTERRUPTED and not interrupted.cancel_requested
    assert scheduler.get(waiting.id).status is ActivityStatus.WAITING
    assert ids(scheduler.next_runnable_in("cpu")) == [waiting.id]
    resumed = scheduler.resume(running.id)
    assert resumed.status is ActivityStatus.WAITING and resumed.message == ""
    assert ids(scheduler.next_runnable_in("cpu")) == [running.id]
    with pytest.raises(ActivityError) as raised:
        scheduler.resume(running.id)
    expect_code(ActivityErrorCode.INVALID_TRANSITION, raised)


def test_discard_interrupted_cancels_it() -> None:
    """Cancelling an interrupted activity discards it."""
    scheduler = make_scheduler()
    activity = scheduler.submit("train", COMPUTE)
    scheduler.start(activity.id)
    scheduler.recover_after_restart()
    assert scheduler.cancel(activity.id).status is ActivityStatus.CANCELLED


def test_submit_keeps_params_and_lists_activities() -> None:
    """Worker parameters are stored; listing filters like the store."""
    scheduler = make_scheduler()
    activity = scheduler.submit("thumbs", ActivityNeeds.LIGHT, params={"size": 3})
    other = scheduler.submit("train", COMPUTE)
    assert scheduler.get(activity.id).params == {"size": 3} and other.params == {}
    assert ids(scheduler.list_activities(queue="light")) == [activity.id]
    assert ids(scheduler.list_activities(statuses=(ActivityStatus.WAITING,))) == [activity.id, other.id]


def test_discard_only_accepts_interrupted() -> None:
    """Discard cancels an interrupted activity and its dependents, and refuses any other state."""
    scheduler = make_scheduler()
    activity = scheduler.submit("train", COMPUTE)
    dependent = scheduler.submit("export", COMPUTE, after=activity.id)
    with pytest.raises(ActivityError) as raised:
        scheduler.discard(activity.id)
    expect_code(ActivityErrorCode.INVALID_TRANSITION, raised)
    scheduler.start(activity.id)
    scheduler.recover_after_restart()
    assert scheduler.discard(activity.id).status is ActivityStatus.CANCELLED
    assert scheduler.get(dependent.id).status is ActivityStatus.CANCELLED


def test_cancelled_activity_resumes_only_when_it_keeps_progress() -> None:
    """A cancelled activity of a resumable kind goes back to waiting; one that keeps nothing does not."""
    scheduler = make_scheduler()
    exact = scheduler.submit("run", COMPUTE, resumable=ResumeLevel.EXACT)
    plain = scheduler.submit("train", COMPUTE)
    for activity in (exact, plain):
        scheduler.start(activity.id)
        scheduler.cancel(activity.id)
        scheduler.confirm_cancelled(activity.id)
    resumed = scheduler.resume(exact.id)
    assert resumed.status is ActivityStatus.WAITING and not resumed.cancel_requested
    with pytest.raises(ActivityError) as raised:
        scheduler.resume(plain.id)
    expect_code(ActivityErrorCode.INVALID_TRANSITION, raised)


def test_cancelled_activity_cannot_resume_after_a_dead_dependency() -> None:
    """Resuming is refused when the activity it waits for failed or was cancelled."""
    scheduler = make_scheduler()
    first = scheduler.submit("run", COMPUTE, resumable=ResumeLevel.EXACT)
    second = scheduler.submit("run", COMPUTE, resumable=ResumeLevel.EXACT, after=first.id)
    scheduler.cancel(first.id)
    assert scheduler.get(second.id).status is ActivityStatus.CANCELLED
    with pytest.raises(ActivityError) as raised:
        scheduler.resume(second.id)
    expect_code(ActivityErrorCode.DEPENDENCY_FAILED, raised)
