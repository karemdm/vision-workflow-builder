"""Tests for vision_workflow_builder.activities.runner."""

import contextlib
import json
import os
import threading
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from vision_workflow_builder.activities import runner as runner_module
from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.kinds import DEBUG_SLEEP_KIND, KindRegistry, WorkerKind
from vision_workflow_builder.activities.launcher import KillReason, WorkerExit
from vision_workflow_builder.activities.models import ActivityStatus, ResumeLevel
from vision_workflow_builder.activities.protocol import PROTOCOL_VERSION, MessageType, WorkerMessage
from vision_workflow_builder.activities.queues import ActivityNeeds
from vision_workflow_builder.activities.runner import (
    CANCELLED,
    CREATED,
    DONE,
    EVENT_TYPES,
    FAILED,
    FINALISE_FAILED,
    FINALISE_FAILED_MESSAGE,
    INTERRUPTED,
    LOG,
    MOVED,
    PROGRESS,
    QUEUED,
    STARTED,
    WORKER_CRASHED,
    WORKER_ERROR,
    WORKER_INTERNAL,
    WORKER_LAUNCH_FAILED,
    WORKER_OUT_OF_MEMORY,
    WORKER_UNRESPONSIVE,
    ActivityRunner,
    RunnerOptions,
    crash_error,
    reported_error,
)
from vision_workflow_builder.activities.scheduler import Scheduler
from vision_workflow_builder.activities.settings import (
    INPUT_FILE_NAME,
    INPUT_FILE_PARAM,
    STDERR_FILE_NAME,
    LauncherSettings,
)
from vision_workflow_builder.activities.store import InMemoryActivityStore
from vision_workflow_builder.core.errors import AppError

REPO_ROOT = Path(__file__).resolve().parents[3]
WAIT_SECONDS = 30.0
FAKE_TOKEN = "hf_" + "Zz9Yy8Xx7Ww6Vv5U"


class Sink:
    """Collects published and recorded events."""

    def __init__(self) -> None:
        """Start empty."""
        self.events: list[tuple[str, dict[str, Any], str | None]] = []
        self.recorded: list[str] = []
        self.changed = threading.Condition()

    def publish(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> None:
        """Record a live event.

        Args:
            event_type: Event type.
            data: Payload.
            activity_id: Activity.
        """
        with self.changed:
            self.events.append((event_type, data, activity_id))
            self.changed.notify_all()

    def append(
        self, kind: str, payload: dict[str, Any], activity_id: str | None, project_id: str | None
    ) -> None:
        """Record a durable event.

        Args:
            kind: Event type.
            payload: Payload.
            activity_id: Activity.
            project_id: Project.
        """
        self.recorded.append(kind)

    def types(self, activity_id: str | None = None) -> list[str]:
        """List event types, optionally for one activity.

        Args:
            activity_id: Activity filter.

        Returns:
            The types in order.
        """
        with self.changed:
            return [kind for kind, _, owner in self.events if activity_id is None or owner == activity_id]

    def wait_for(self, event_type: str, activity_id: str) -> dict[str, Any]:
        """Wait until an event of an activity arrives.

        Args:
            event_type: Expected type.
            activity_id: Activity.

        Returns:
            Its payload.
        """
        with self.changed:
            found = self.changed.wait_for(
                lambda: any(kind == event_type and owner == activity_id for kind, _, owner in self.events),
                WAIT_SECONDS,
            )
            assert found, f"{event_type} for {activity_id} never came: {self.events}"
            return next(
                data for kind, data, owner in self.events if kind == event_type and owner == activity_id
            )


class FakeWorker:
    """Worker double driven by the test."""

    def __init__(self, arguments: dict[str, Any]) -> None:
        """Keep the launch arguments.

        Args:
            arguments: Keyword arguments given to the launch function.
        """
        self.arguments = arguments
        self.cancel_requested = False
        self.killed: KillReason | None = None

    def request_cancel(self) -> None:
        """Remember the cancel request."""
        self.cancel_requested = True

    def kill(self, reason: KillReason = KillReason.REQUESTED) -> None:
        """Remember the kill.

        Args:
            reason: Why.
        """
        self.killed = reason

    def wait(self, timeout: float | None = None) -> WorkerExit | None:
        """Return at once.

        Args:
            timeout: Ignored.

        Returns:
            ``None``.
        """
        return None

    def send(self, message_type: MessageType, **payload: Any) -> None:
        """Deliver a message as the reader thread would.

        Args:
            message_type: Kind of message.
            **payload: Its fields.
        """
        activity_id = self.arguments["activity_id"]
        self.arguments["on_message"](WorkerMessage(PROTOCOL_VERSION, message_type, 0.0, activity_id, payload))

    def exit(self, returncode: int = 0, killed: KillReason | None = None) -> None:
        """End the worker as the reader thread would.

        Args:
            returncode: Exit code.
            killed: Kill reason.
        """
        self.arguments["on_exit"](WorkerExit(returncode, self.cancel_requested, killed))


class FakeLauncher:
    """Launch function double that keeps the fake workers."""

    def __init__(self, failure: Exception | None = None) -> None:
        """Prepare the launcher.

        Args:
            failure: Exception raised instead of launching, if any.
        """
        self.workers: dict[str, FakeWorker] = {}
        self.failure = failure

    def __call__(
        self, activity_id: str, activity_dir: Path, spec: dict[str, Any], entry: list[str], **options: Any
    ) -> FakeWorker:
        """Start a fake worker.

        Args:
            activity_id: Activity.
            activity_dir: Folder.
            spec: Worker spec.
            entry: Entry arguments.
            **options: Callbacks and settings.

        Returns:
            The fake worker.

        Raises:
            Exception: The configured failure.
        """
        if self.failure is not None:
            raise self.failure
        worker = FakeWorker(
            {"activity_id": activity_id, "activity_dir": activity_dir, "spec": spec, **options}
        )
        self.workers[activity_id] = worker
        return worker


class BlockingLauncher(FakeLauncher):
    """Launcher that waits inside the launch call until the test lets it go."""

    def __init__(self) -> None:
        """Prepare the gates."""
        super().__init__()
        self.entered = threading.Event()
        self.release = threading.Event()

    def __call__(
        self, activity_id: str, activity_dir: Path, spec: dict[str, Any], entry: list[str], **options: Any
    ) -> FakeWorker:
        """Announce the launch, wait for the release, then start a fake worker.

        Args:
            activity_id: Activity.
            activity_dir: Folder.
            spec: Worker spec.
            entry: Entry arguments.
            **options: Callbacks and settings.

        Returns:
            The fake worker.
        """
        self.entered.set()
        assert self.release.wait(WAIT_SECONDS)
        return super().__call__(activity_id, activity_dir, spec, entry, **options)


class SnapshotRendezvous:
    """Makes two threads take their first idle-activity snapshot at the same moment."""

    def __init__(self, scheduler: Scheduler) -> None:
        """Wrap the scheduler listing.

        Args:
            scheduler: Scheduler whose ``list_activities`` is wrapped.
        """
        self._list = scheduler.list_activities
        self._barrier = threading.Barrier(2, timeout=0.3)
        self._seen = threading.local()

    def __call__(self, *, statuses: Any = None, **options: Any) -> Any:
        """List activities, meeting the other thread first on the thread's first idle listing.

        Args:
            statuses: Status filter.
            **options: Other filters.

        Returns:
            The listed activities.
        """
        if statuses is not None and ActivityStatus.WAITING in statuses and not hasattr(self._seen, "met"):
            self._seen.met = True
            with contextlib.suppress(threading.BrokenBarrierError):
                self._barrier.wait()
        return self._list(statuses=statuses, **options)


class CancelDuringLaunch:
    """Launch function that cancels the activity before it returns the worker."""

    def __init__(self, runner: ActivityRunner) -> None:
        """Remember the runner.

        Args:
            runner: Runner whose scheduler cancels the activity.
        """
        self.runner = runner
        self.worker: FakeWorker | None = None

    def __call__(self, activity_id: str, *arguments: Any, **options: Any) -> FakeWorker:
        """Cancel the activity, then build the worker.

        Args:
            activity_id: Activity to launch.
            *arguments: Ignored.
            **options: Passed to the worker.

        Returns:
            The fake worker.
        """
        self.runner.scheduler.cancel(activity_id)
        self.worker = FakeWorker({"activity_id": activity_id, **options})
        return self.worker


def launch_and_finish(activity_id: str, *arguments: Any, **options: Any) -> FakeWorker:
    """Launch a worker that says done and exits before the launch returns.

    Args:
        activity_id: Activity to launch.
        *arguments: Ignored.
        **options: Passed to the worker.

    Returns:
        The fake worker.
    """
    worker = FakeWorker({"activity_id": activity_id, **options})
    worker.send(MessageType.DONE)
    worker.exit(0)
    return worker


class BrokenStart:
    """Replacement of ``start_runnable`` that always raises and counts its calls."""

    def __init__(self) -> None:
        """Start with no calls."""
        self.calls = 0
        self.enough = threading.Event()

    def __call__(self) -> list[Any]:
        """Count the call and raise.

        Raises:
            RuntimeError: Always.
        """
        self.calls += 1
        if self.calls >= 2:
            self.enough.set()
        raise RuntimeError("boom")


class RecordingFinaliser:
    """Finaliser that records what it saw and returns a result holding a secret."""

    def __init__(self, runner: ActivityRunner) -> None:
        """Remember the runner.

        Args:
            runner: Runner asked for the status of the activity.
        """
        self.runner = runner
        self.seen: list[tuple[str, dict[str, Any], ActivityStatus]] = []

    def __call__(self, activity: Any, result: dict[str, Any]) -> dict[str, Any]:
        """Record the call.

        Args:
            activity: The activity.
            result: Worker result.

        Returns:
            A result with a secret that must be masked.
        """
        self.seen.append((activity.id, result, self.runner.get(activity.id).status))
        return {"stored": True, "token": FAKE_TOKEN}


class RaisingFinaliser:
    """Finaliser that raises the error it was given."""

    def __init__(self, error: Exception) -> None:
        """Remember the error.

        Args:
            error: What to raise.
        """
        self.error = error

    def __call__(self, activity: Any, result: dict[str, Any]) -> dict[str, Any]:
        """Raise.

        Args:
            activity: Ignored.
            result: Ignored.

        Raises:
            Exception: The configured error.
        """
        raise self.error


class BlockingFinaliser:
    """Finaliser that waits until the test releases it."""

    def __init__(self) -> None:
        """Create the events."""
        self.entered = threading.Event()
        self.release = threading.Event()

    def __call__(self, activity: Any, result: dict[str, Any]) -> dict[str, Any]:
        """Signal that it runs, wait for the release and apply.

        Args:
            activity: Ignored.
            result: Ignored.

        Returns:
            A result marking the application.
        """
        self.entered.set()
        assert self.release.wait(WAIT_SECONDS)
        return {"applied": True}


def make_runner(
    tmp_path: Path,
    launcher: Callable[..., Any] | None = None,
    progress_interval: float = 0.0,
    stop_wait: float | None = None,
) -> tuple[ActivityRunner, Sink]:
    """Build a runner on an in-memory store with a fake launcher.

    Args:
        tmp_path: Temporary folder.
        launcher: Launch function; a ``FakeLauncher`` when ``None``.
        progress_interval: Minimum seconds between two stored progress reports (0: every report).
        stop_wait: Seconds ``stop`` waits at most; the default of the options when ``None``.

    Returns:
        The runner (not started) and its event sink.
    """
    sink = Sink()
    stop_options = {} if stop_wait is None else {"stop_wait": stop_wait}
    kinds = KindRegistry()
    kinds.register(WorkerKind("light", ("-m", "x"), ActivityNeeds.LIGHT))
    runner = ActivityRunner(
        Scheduler(InMemoryActivityStore()),
        kinds,
        sink,
        tmp_path,
        recorder=sink,
        options=RunnerOptions(wake_interval=0.05, progress_interval=progress_interval, **stop_options),
        launch=launcher or FakeLauncher(),
    )
    return runner, sink


def test_event_types_are_the_documented_ones() -> None:
    """The runner publishes exactly the documented activity event types."""
    assert {kind.removeprefix("activity.") for kind in EVENT_TYPES} == {
        "created",
        "queued",
        "started",
        "progress",
        "log",
        "done",
        "failed",
        "cancelled",
        "interrupted",
        "moved",
    }


def test_submit_start_progress_and_done(tmp_path: Path) -> None:
    """A submitted activity starts, reports progress and logs, and ends done with its result."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)
    activity = runner.submit("light", {"n": 1}, project_id="p")
    assert runner.start_runnable()[0].id == activity.id
    worker = launcher.workers[activity.id]
    assert worker.arguments["spec"] == {"kind": "light", "params": {"n": 1}}
    assert runner.running_ids == [activity.id]
    worker.send(MessageType.PROGRESS, progress=0.5, message=f"half {FAKE_TOKEN}")
    worker.send(MessageType.LOG, message="hello")
    worker.send(MessageType.WARNING, message="careful")
    worker.send(MessageType.EPOCH, epoch=2, loss=0.1)
    worker.send(MessageType.ITEM, item={"item_id": "i1", "status": "done", "trace": []})
    worker.send(MessageType.HEARTBEAT)
    worker.send(MessageType.RESULT, result={"ok": True})
    worker.send(MessageType.DONE)
    stored = runner.get(activity.id)
    assert stored.progress == 0.5 and FAKE_TOKEN not in stored.message
    worker.exit(0)
    done = runner.get(activity.id)
    assert done.status is ActivityStatus.DONE and done.result == {"ok": True}
    assert sink.types(activity.id) == [CREATED, QUEUED, STARTED, PROGRESS, LOG, LOG, LOG, LOG, DONE]
    logs = [data for kind, data, _ in sink.events if kind == LOG]
    assert [log["level"] for log in logs] == ["log", "warning", "epoch", "item"]
    assert logs[2]["metrics"] == {"loss": 0.1}
    assert (logs[3]["message"], logs[3]["item_id"]) == ("Item i1: done", "i1")
    assert PROGRESS not in sink.recorded and DONE in sink.recorded
    assert runner.running_ids == []


def test_progress_after_the_end_is_ignored(tmp_path: Path) -> None:
    """A late progress line for a finished activity does not change it."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)
    activity = runner.submit("light")
    runner.start_runnable()
    worker = launcher.workers[activity.id]
    worker.send(MessageType.DONE)
    worker.exit(0)
    worker.send(MessageType.PROGRESS, progress=0.2)
    assert runner.get(activity.id).progress == 1.0
    worker.exit(0)
    assert sink.types(activity.id).count(DONE) == 1


@pytest.mark.parametrize(
    ("messages", "returncode", "killed", "code"),
    [
        ([(MessageType.ERROR, {"message": f"bad {FAKE_TOKEN}"})], 1, None, WORKER_ERROR),
        ([(MessageType.ERROR, {"message": "CUDA out of memory"})], 1, None, WORKER_OUT_OF_MEMORY),
        ([], 3, None, WORKER_CRASHED),
        ([], -9, KillReason.WATCHDOG, WORKER_UNRESPONSIVE),
    ],
)
def test_failures_are_explained(
    tmp_path: Path,
    messages: list[tuple[MessageType, dict[str, Any]]],
    returncode: int,
    killed: KillReason | None,
    code: str,
) -> None:
    """Reported errors, crashes and watchdog kills fail the activity with a code; secrets are masked."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)
    activity = runner.submit("light")
    runner.start_runnable()
    worker = launcher.workers[activity.id]
    for message_type, payload in messages:
        worker.send(message_type, **payload)
    worker.exit(returncode, killed)
    failed = runner.get(activity.id)
    assert failed.status is ActivityStatus.FAILED and failed.error is not None
    assert failed.error["code"] == code and FAKE_TOKEN not in str(failed.error)
    assert sink.types(activity.id)[-1] == FAILED


def test_crash_error_reads_memory_errors_from_the_log() -> None:
    """A crash whose log mentions memory is reported as out of memory; codes in errors are kept."""
    assert crash_error(WorkerExit(1, False, None), "MemoryError")["code"] == WORKER_OUT_OF_MEMORY
    assert reported_error({"message": "x", "code": "custom"})["code"] == "custom"


def test_cancel_running_waiting_and_cascade(tmp_path: Path) -> None:
    """Cancelling a running activity asks the worker; its dependents are cancelled when it ends."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)
    running = runner.submit("light")
    dependent = runner.submit("light", after=running.id)
    runner.start_runnable()
    waiting = runner.submit(DEBUG_SLEEP_KIND)
    flagged = runner.cancel(running.id)
    assert flagged.status is ActivityStatus.RUNNING and flagged.cancel_requested
    worker = launcher.workers[running.id]
    assert worker.cancel_requested
    worker.exit(0)
    assert runner.get(running.id).status is ActivityStatus.CANCELLED
    assert sink.types(dependent.id)[-1] == CANCELLED
    assert runner.cancel(waiting.id).status is ActivityStatus.CANCELLED
    with pytest.raises(ActivityError) as raised:
        runner.cancel(waiting.id)
    assert raised.value.code is ActivityErrorCode.INVALID_TRANSITION


def test_cancel_during_launch_reaches_the_worker(tmp_path: Path) -> None:
    """A cancel recorded before the worker is registered is passed on right after launch."""
    runner, _ = make_runner(tmp_path)
    launch = CancelDuringLaunch(runner)
    runner._launch = launch
    runner.submit("light")
    runner.start_runnable()
    assert launch.worker is not None and launch.worker.cancel_requested


def test_worker_that_ends_during_launch_is_finished_once(tmp_path: Path) -> None:
    """A worker that exits before the launch function returns is finished and not kept."""
    runner, _sink = make_runner(tmp_path)

    runner._launch = launch_and_finish
    activity = runner.submit("light")
    runner.start_runnable()
    assert runner.get(activity.id).status is ActivityStatus.DONE and runner.running_ids == []


def test_launch_failure_and_unknown_kind_fail_the_activity(tmp_path: Path) -> None:
    """A worker that cannot start, or a kind no longer registered, fails the activity."""
    runner, _ = make_runner(tmp_path, FakeLauncher(OSError(f"no python {FAKE_TOKEN}")))
    activity = runner.submit("light")
    assert runner.start_runnable() == []
    failed = runner.get(activity.id)
    assert failed.error is not None and failed.error["code"] == WORKER_LAUNCH_FAILED
    assert FAKE_TOKEN not in failed.error["message"]
    orphan = runner.scheduler.submit("vanished", ActivityNeeds.LIGHT)
    runner.start_runnable()
    error = runner.get(orphan.id).error
    assert error is not None and error["code"] == "activity_unknown_kind"


def test_move_resume_discard_and_restart(tmp_path: Path) -> None:
    """Moves publish ``moved``; start interrupts left-over running activities; resume and discard work."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)
    first, second = runner.submit(DEBUG_SLEEP_KIND), runner.submit(DEBUG_SLEEP_KIND)
    assert runner.move(second.id, 0).position == 0
    assert sink.types(second.id)[-1] == MOVED
    runner.scheduler.start(second.id)
    runner.scheduler.start(first.id)
    runner.scheduler.cancel(first.id)
    restarted = ActivityRunner(runner.scheduler, runner.kinds, sink, tmp_path, launch=launcher)
    assert [item.id for item in restarted.start()] == [second.id]
    restarted.stop()
    assert runner.get(first.id).status is ActivityStatus.CANCELLED
    assert sink.types(second.id)[-1] == INTERRUPTED
    resumed = restarted.resume(second.id)
    assert resumed.status is ActivityStatus.WAITING and sink.types(second.id)[-1] == QUEUED
    restarted.scheduler.start(second.id)
    restarted.scheduler.recover_after_restart()
    assert restarted.discard(second.id).status is ActivityStatus.CANCELLED
    with pytest.raises(ActivityError):
        restarted.discard(second.id)


def test_loop_starts_activities_and_stop_interrupts_them(tmp_path: Path) -> None:
    """The background thread starts what is submitted; stopping kills workers and interrupts them."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)
    runner.start()
    activity = runner.submit("light")
    sink.wait_for(STARTED, activity.id)
    worker = launcher.workers[activity.id]
    assert [item.id for item in runner.stop()] == [activity.id]
    assert worker.killed is KillReason.REQUESTED
    worker.exit(-9, KillReason.REQUESTED)
    assert runner.get(activity.id).status is ActivityStatus.INTERRUPTED


def test_loop_survives_errors(tmp_path: Path, caplog: pytest.LogCaptureFixture) -> None:
    """An unexpected error while starting activities is logged and the loop keeps going."""
    runner, _ = make_runner(tmp_path)
    broken = BrokenStart()
    runner.start_runnable = broken  # type: ignore[method-assign]
    runner.start()
    assert broken.enough.wait(WAIT_SECONDS)
    runner.stop()
    assert "could not start runnable activities" in caplog.text


@pytest.fixture
def no_subprocess_coverage(monkeypatch: pytest.MonkeyPatch) -> None:
    """Keep pytest-cov out of real workers (workers are excluded from coverage).

    Args:
        monkeypatch: Pytest helper to change the environment.
    """
    for name in list(os.environ):
        if name.startswith("COV_CORE_"):
            monkeypatch.delenv(name)


@pytest.mark.usefixtures("no_subprocess_coverage")
def test_real_debug_worker_runs_to_done(tmp_path: Path) -> None:
    """The built-in debug worker runs as a real subprocess and finishes."""
    sink = Sink()
    options = RunnerOptions(
        launcher_settings=LauncherSettings(heartbeat_timeout=60, cancel_grace=5, monitor_interval=0.05),
        worker_env={"PYTHONPATH": str(REPO_ROOT / "src")},
        wake_interval=0.05,
    )
    runner = ActivityRunner(
        Scheduler(InMemoryActivityStore()), KindRegistry(), sink, tmp_path, options=options
    )
    runner.start()
    try:
        activity = runner.submit(DEBUG_SLEEP_KIND, {"steps": 3, "delay": 0.01})
        sink.wait_for(DONE, activity.id)
    finally:
        runner.stop()
    assert runner.get(activity.id).result == {"steps": 3}
    assert (tmp_path / activity.id / STDERR_FILE_NAME).exists()


def test_activity_left_running_by_a_finish_error_is_failed_by_reconcile(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    """An unexpected error while finishing leaves the activity running; reconcile then fails it."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)
    activity = runner.submit("light")
    runner.start_runnable()
    worker = launcher.workers[activity.id]
    with monkeypatch.context() as patch:
        patch.setattr(runner.scheduler, "complete", broken_complete)
        worker.send(MessageType.DONE)
        worker.exit(0)
    assert runner.get(activity.id).status is ActivityStatus.RUNNING
    assert "could not finish activity" in caplog.text
    assert runner.reconcile() == [activity.id]
    failed = runner.get(activity.id)
    assert failed.status is ActivityStatus.FAILED and failed.error["code"] == WORKER_INTERNAL
    assert sink.types(activity.id)[-1] == FAILED
    assert runner.reconcile() == []


def test_reconcile_leaves_followed_activities_alone(tmp_path: Path) -> None:
    """An activity whose worker is still followed is not touched."""
    runner, _ = make_runner(tmp_path)
    activity = runner.submit("light")
    runner.start_runnable()
    assert runner.reconcile() == []
    assert runner.get(activity.id).status is ActivityStatus.RUNNING


def broken_complete(activity_id: str, result: dict[str, Any] | None = None) -> Any:
    """Stand-in for ``Scheduler.complete`` that fails like a locked database.

    Args:
        activity_id: Activity.
        result: Result.

    Raises:
        OSError: Always.
    """
    raise OSError("database is locked")


def test_concurrent_finishes_publish_each_cascaded_cancel_once(tmp_path: Path) -> None:
    """Two activities failing at once cancel their shared dependent once, not twice."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)
    first, second = runner.submit("light"), runner.submit("light")
    dependent = runner.submit("light", after=first.id)
    runner.start_runnable()
    runner.scheduler.list_activities = SnapshotRendezvous(runner.scheduler)  # type: ignore[method-assign]
    threads = [
        threading.Thread(target=launcher.workers[activity.id].exit, args=(1,)) for activity in (first, second)
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(WAIT_SECONDS)
    assert sink.types(dependent.id).count(CANCELLED) == 1


def test_worker_launched_while_stopping_is_killed(tmp_path: Path) -> None:
    """A worker whose launch ends after ``stop`` began is killed, not left running."""
    launcher = BlockingLauncher()
    runner, _ = make_runner(tmp_path, launcher)
    activity = runner.submit("light")
    later = runner.submit("light")
    starter = threading.Thread(target=runner.start_runnable)
    starter.start()
    assert launcher.entered.wait(WAIT_SECONDS)
    runner.stop()
    launcher.release.set()
    starter.join(WAIT_SECONDS)
    assert launcher.workers[activity.id].killed is KillReason.REQUESTED
    assert runner.running_ids == [] and later.id not in launcher.workers


def test_progress_is_coalesced_and_the_last_value_is_written_on_exit(tmp_path: Path) -> None:
    """Within one interval only the first report is stored; the latest one is stored when the worker ends."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher, progress_interval=3600)
    activity = runner.submit("light")
    runner.start_runnable()
    worker = launcher.workers[activity.id]
    worker.send(MessageType.PROGRESS, progress=0.1, message="first")
    worker.send(MessageType.PROGRESS, progress=0.5, message="half")
    worker.send(MessageType.PROGRESS, progress=0.9)
    assert runner.get(activity.id).progress == 0.1
    worker.send(MessageType.DONE)
    worker.exit(0)
    stored = [data["progress"] for kind, data, _ in sink.events if kind == PROGRESS]
    assert stored == [0.1, 0.9]
    assert sink.events[-2][1]["message"] == "half"


def test_activity_ended_elsewhere_is_not_started_and_late_writes_are_ignored(tmp_path: Path) -> None:
    """A stale runnable is skipped; late progress and final state of an ended activity are ignored."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher, progress_interval=3600)
    stale = runner.submit("light")
    runner.scheduler.cancel(stale.id)
    runner.scheduler.next_runnable = lambda: [stale]  # type: ignore[method-assign]
    assert runner.start_runnable() == []
    activity = runner.submit("light")
    runner.scheduler.next_runnable = lambda: [runner.get(activity.id)]  # type: ignore[method-assign]
    runner.start_runnable()
    worker = launcher.workers[activity.id]
    worker.send(MessageType.PROGRESS, progress=0.1)
    worker.send(MessageType.PROGRESS, progress=0.2)
    runner.scheduler.fail(activity.id, {})
    worker.send(MessageType.DONE)
    worker.exit(0)
    assert runner.get(activity.id).status is ActivityStatus.FAILED
    assert DONE not in sink.types(activity.id) and runner.running_ids == []


def test_finaliser_replaces_the_result_before_the_activity_is_done(tmp_path: Path) -> None:
    """The finaliser of the kind sees the activity and the worker result; its return value is stored."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)
    finalise = RecordingFinaliser(runner)
    runner.register_finaliser("light", finalise)
    activity = runner.submit("light", project_id="p")
    runner.start_runnable()
    worker = launcher.workers[activity.id]
    worker.send(MessageType.RESULT, result={"manifest": "m.json"})
    worker.send(MessageType.DONE)
    worker.exit(0)
    assert finalise.seen == [(activity.id, {"manifest": "m.json"}, ActivityStatus.RUNNING)]
    done = runner.get(activity.id)
    assert done.status is ActivityStatus.DONE and done.result is not None
    assert done.result["stored"] is True and FAKE_TOKEN not in str(done.result)
    assert sink.types(activity.id)[-1] == DONE


@pytest.mark.parametrize(
    ("raised", "code"),
    [
        (AppError("validation_error", {"field": "manifest"}, f"bad {FAKE_TOKEN}"), "validation_error"),
        (RuntimeError(f"disk {FAKE_TOKEN}"), FINALISE_FAILED),
    ],
)
def test_finaliser_failure_ends_the_activity_failed_with_a_masked_error(
    tmp_path: Path, caplog: pytest.LogCaptureFixture, raised: Exception, code: str
) -> None:
    """A finaliser that raises fails the activity with a coded error; no secret reaches the store."""
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher)

    runner.register_finaliser("light", RaisingFinaliser(raised))
    activity = runner.submit("light")
    runner.start_runnable()
    worker = launcher.workers[activity.id]
    worker.send(MessageType.DONE)
    worker.exit(0)
    failed = runner.get(activity.id)
    assert failed.status is ActivityStatus.FAILED and failed.error is not None
    assert failed.error["code"] == code and FAKE_TOKEN not in str(failed.error)
    assert "could not apply the result" in caplog.text
    if code == FINALISE_FAILED:  # an unexpected error shows a fixed text: no path or library message
        assert failed.error["message"] == FINALISE_FAILED_MESSAGE and "disk" not in str(failed.error)
    assert DONE not in sink.types(activity.id) and FAILED in sink.types(activity.id)
    assert runner.running_ids == []


def start_finishing(
    tmp_path: Path, finalise: BlockingFinaliser, stop_wait: float | None = None
) -> tuple[ActivityRunner, Any, threading.Thread]:
    """Run an activity whose worker said done and whose finaliser is blocked.

    Args:
        tmp_path: Temporary folder.
        finalise: Blocking finaliser registered for the kind.
        stop_wait: Seconds ``stop`` waits at most.

    Returns:
        The started runner, the activity and the thread that ends the worker (it ends when the finaliser
        returns).
    """
    launcher = FakeLauncher()
    runner, sink = make_runner(tmp_path, launcher, stop_wait=stop_wait)
    runner.register_finaliser("light", finalise)
    runner.start()
    activity = runner.submit("light")
    sink.wait_for(STARTED, activity.id)
    worker = launcher.workers[activity.id]
    worker.send(MessageType.DONE)
    ending = threading.Thread(target=worker.exit)
    ending.start()
    assert finalise.entered.wait(WAIT_SECONDS)
    return runner, activity, ending


def test_stop_waits_for_a_finaliser_that_is_running(tmp_path: Path) -> None:
    """An activity being finalised when the runner stops ends done instead of interrupted."""
    finalise = BlockingFinaliser()
    runner, activity, ending = start_finishing(tmp_path, finalise)
    interrupted: list[Any] = []
    stopping = threading.Thread(target=lambda: interrupted.extend(runner.stop()))
    stopping.start()
    assert runner._stopping.wait(WAIT_SECONDS)
    assert runner.get(activity.id).status is ActivityStatus.RUNNING and activity.id in runner._finishing
    finalise.release.set()
    stopping.join(WAIT_SECONDS)
    ending.join(WAIT_SECONDS)
    assert interrupted == []
    done = runner.get(activity.id)
    assert done.status is ActivityStatus.DONE and done.result == {"applied": True}


def test_stop_gives_up_on_a_finaliser_that_outlasts_the_deadline(tmp_path: Path) -> None:
    """The activity ends interrupted, ``stop`` does not raise and the late result is ignored."""
    finalise = BlockingFinaliser()
    runner, activity, ending = start_finishing(tmp_path, finalise, stop_wait=0.1)
    interrupted = runner.stop()
    assert [item.id for item in interrupted] == [activity.id]
    assert runner.get(activity.id).status is ActivityStatus.INTERRUPTED
    finalise.release.set()
    ending.join(WAIT_SECONDS)
    assert not ending.is_alive() and activity.id not in runner._finishing
    assert runner.get(activity.id).status is ActivityStatus.INTERRUPTED


def test_cancel_while_the_result_is_being_applied_is_refused(tmp_path: Path) -> None:
    """A cancel during finalising answers ``activity_finishing`` and the activity still ends done."""
    finalise = BlockingFinaliser()
    runner, activity, ending = start_finishing(tmp_path, finalise)
    with pytest.raises(ActivityError) as raised:
        runner.cancel(activity.id)
    assert raised.value.code is ActivityErrorCode.FINISHING
    assert not runner.get(activity.id).cancel_requested
    finalise.release.set()
    ending.join(WAIT_SECONDS)
    runner.stop()
    assert runner.get(activity.id).status is ActivityStatus.DONE


def test_large_input_goes_to_a_file_and_a_cancelled_run_resumes_with_it(tmp_path: Path) -> None:
    """Big worker input is written before the start and not stored; cancelled exact activities resume."""
    launcher = FakeLauncher()
    runner, _ = make_runner(tmp_path, launcher)
    runner.kinds.register(WorkerKind("exact", ("-m", "x"), ActivityNeeds.LIGHT, resumable=ResumeLevel.EXACT))
    document = {"items": list(range(5))}
    activity = runner.submit("exact", {"small": 1}, large_input=document)
    assert activity.params == {"small": 1, INPUT_FILE_PARAM: INPUT_FILE_NAME}
    assert json.loads((tmp_path / activity.id / INPUT_FILE_NAME).read_text(encoding="utf-8")) == document
    runner.start_runnable()
    runner.cancel(activity.id)
    launcher.workers[activity.id].exit(0)
    assert runner.get(activity.id).status is ActivityStatus.CANCELLED
    assert runner.resume(activity.id).status is ActivityStatus.WAITING
    assert [started.id for started in runner.start_runnable()] == [activity.id]
    assert not runner.get(activity.id).cancel_requested


def test_failing_to_store_the_input_cancels_the_activity(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """When the input file cannot be written the new activity is cancelled instead of left waiting."""

    def refuse(_folder: Path, _document: object) -> None:
        raise OSError("disk full")

    runner, _ = make_runner(tmp_path)
    monkeypatch.setattr(runner_module, "write_input", refuse)
    with pytest.raises(OSError, match="disk full"):
        runner.submit("light", large_input={"x": 1})
    (stranded,) = runner.scheduler.list_activities()
    assert stranded.status is ActivityStatus.CANCELLED
