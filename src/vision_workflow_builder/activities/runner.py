"""Runner service: starts the runnable activities as workers and turns their messages into state and events.

The runner lives in the server process. A background thread waits on a wake-up event (set on submit,
resume, cancel and whenever a worker ends) and starts what ``Scheduler.next_runnable`` allows. Worker
messages arrive on the launcher's reader threads: progress is recorded through the scheduler, logs are
forwarded, and the activity is finished when its process has ended. Every change is published as an
event (``activity.created``, ``queued``, ``started``, ``progress``, ``log``, ``done``, ``failed``,
``cancelled``, ``interrupted``, ``moved``). Texts from workers have their secrets masked before they
reach events or the database.

On start, activities left running by a previous process become interrupted and are never resumed
automatically; on stop, running workers are killed and their activities become interrupted too. A
worker whose launch finishes after ``stop`` began is killed as soon as it exists.

Progress is stored and published at most twice per second per activity (``ProgressCoalescer``): the
latest value wins and the last one is written when the worker ends.

A server-side finaliser can be registered per kind (``register_finaliser``). It runs after the worker
said ``done`` and before the activity is stored as done: it receives the activity and the worker result and
returns the result to store. When it raises, the activity ends failed with a coded, masked error. It runs on
the reader thread of the worker, outside every runner lock. While it runs the activity cannot be cancelled
(``activity_finishing``). ``stop`` waits for it within the one ``stop_wait`` deadline it shares with the
workers, then interrupts what is still running.

The masking of worker text, the stderr tail of crashed workers and the out-of-memory diagnosis are
adapted from karemdm/continuous-learning (Apache-2.0).
"""

import logging
import sys
import threading
import time
from collections.abc import Callable, Collection, Mapping
from dataclasses import dataclass, field
from functools import partial
from pathlib import Path
from typing import Any, Protocol

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.kinds import KindRegistry, WorkerKind
from vision_workflow_builder.activities.launcher import (
    KillReason,
    WorkerExit,
    launch_worker,
    write_input,
)
from vision_workflow_builder.activities.models import (
    Activity,
    ActivityPriority,
    ActivityStatus,
    activity_to_dict,
)
from vision_workflow_builder.activities.progress import DEFAULT_PROGRESS_INTERVAL_SECONDS, ProgressCoalescer
from vision_workflow_builder.activities.protocol import MessageType, WorkerMessage
from vision_workflow_builder.activities.redact import log_tail, mask_secrets, mask_value, out_of_memory
from vision_workflow_builder.activities.scheduler import CANCELLABLE_IDLE_STATUSES, Scheduler
from vision_workflow_builder.activities.settings import (
    INPUT_FILE_NAME,
    INPUT_FILE_PARAM,
    STDERR_FILE_NAME,
    LauncherSettings,
)
from vision_workflow_builder.core.errors import AppError

LOGGER = logging.getLogger(__name__)
CREATED = "activity.created"
QUEUED = "activity.queued"
STARTED = "activity.started"
PROGRESS = "activity.progress"
LOG = "activity.log"
DONE = "activity.done"
FAILED = "activity.failed"
CANCELLED = "activity.cancelled"
INTERRUPTED = "activity.interrupted"
MOVED = "activity.moved"
EVENT_TYPES = (CREATED, QUEUED, STARTED, PROGRESS, LOG, DONE, FAILED, CANCELLED, INTERRUPTED, MOVED)
DEFAULT_WAKE_INTERVAL_SECONDS = 5.0
DEFAULT_STOP_WAIT_SECONDS = 10.0
WORKER_UNRESPONSIVE = "worker_unresponsive"
WORKER_CRASHED = "worker_crashed"
WORKER_OUT_OF_MEMORY = "worker_out_of_memory"
WORKER_ERROR = "worker_error"
WORKER_LAUNCH_FAILED = "worker_launch_failed"
WORKER_INTERNAL = "worker_internal"
FINALISE_FAILED = "activity_finalise_failed"
FINALISE_FAILED_MESSAGE = "Could not apply the result of the worker"


class EventSink(Protocol):
    """Receives live events (the web layer's ``EventBroker`` satisfies it)."""

    def publish(self, event_type: str, data: dict[str, Any], activity_id: str | None = None) -> object:
        """Publish an event.

        Args:
            event_type: Event type.
            data: JSON-serialisable payload.
            activity_id: Activity the event belongs to.

        Returns:
            Whatever the sink returns (the stored event, for the broker).
        """
        ...


class EventRecorder(Protocol):
    """Keeps a durable copy of events (``SqlEventLog`` satisfies it)."""

    def append(
        self, kind: str, payload: dict[str, Any], activity_id: str | None, project_id: str | None
    ) -> None:
        """Record an event.

        Args:
            kind: Event type.
            payload: JSON-serialisable data.
            activity_id: Activity it belongs to.
            project_id: Project it belongs to.
        """
        ...


class RunningWorker(Protocol):
    """The part of ``WorkerProcess`` the runner uses."""

    def request_cancel(self) -> None:
        """Ask the worker to stop."""
        ...

    def kill(self, reason: KillReason = KillReason.REQUESTED) -> None:
        """Kill the worker.

        Args:
            reason: Why it is killed.
        """
        ...

    def wait(self, timeout: float | None = None) -> WorkerExit | None:
        """Wait for the worker to end.

        Args:
            timeout: Maximum seconds to wait.

        Returns:
            How it ended, or ``None`` on timeout.
        """
        ...


Launch = Callable[..., RunningWorker]
Finaliser = Callable[[Activity, dict[str, Any]], dict[str, Any]]


@dataclass
class RunState:
    """What the runner knows about one running activity.

    Attributes:
        activity_id: Identifier of the activity.
        activity_dir: Folder of the run.
        progress: Coalesces the progress writes of the run.
        worker: The worker, once started.
        result: Payload of the ``result`` message, if any.
        done: Whether the worker said ``done``.
        error: Payload of the ``error`` message, if any.
    """

    activity_id: str
    activity_dir: Path
    progress: ProgressCoalescer
    worker: RunningWorker | None = None
    result: dict[str, Any] | None = None
    done: bool = False
    error: dict[str, Any] | None = None


@dataclass(frozen=True)
class RunnerOptions:
    """Tunable parts of the runner.

    Attributes:
        launcher_settings: Timing settings passed to the launcher.
        interpreter: Python interpreter of the workers; defaults to the current one.
        worker_env: Extra environment variables of the workers.
        wake_interval: Seconds between two checks for runnable activities when nothing happens.
        stop_wait: Seconds to wait for killed workers when the runner stops.
        progress_interval: Minimum seconds between two stored progress reports of one activity.
    """

    launcher_settings: LauncherSettings = field(default_factory=LauncherSettings)
    interpreter: str = sys.executable
    worker_env: Mapping[str, str] = field(default_factory=dict)
    wake_interval: float = DEFAULT_WAKE_INTERVAL_SECONDS
    stop_wait: float = DEFAULT_STOP_WAIT_SECONDS
    progress_interval: float = DEFAULT_PROGRESS_INTERVAL_SECONDS


def finalise_error(error: Exception) -> dict[str, Any]:
    """Describe a finaliser that raised, secrets masked.

    Args:
        error: What the finaliser raised.

    Returns:
        The error payload of the failed activity; an ``AppError`` keeps its own code and params, any
        other error gets a fixed message (its text may hold paths or library details; it is only logged).
    """
    if isinstance(error, AppError):
        return {
            "code": error.code,
            "message": mask_secrets(error.detail),
            "params": mask_value(dict(error.params)),
        }
    return {"code": FINALISE_FAILED, "message": FINALISE_FAILED_MESSAGE}


def crash_error(outcome: WorkerExit, stderr_tail: str) -> dict[str, Any]:
    """Describe a worker that ended without ``done`` or ``error``.

    Args:
        outcome: How the process ended.
        stderr_tail: Last lines of its stderr, secrets masked.

    Returns:
        The error payload of the failed activity.
    """
    if outcome.killed is KillReason.WATCHDOG:
        return {"code": WORKER_UNRESPONSIVE, "message": "The worker stopped responding", "log": stderr_tail}
    if out_of_memory(stderr_tail):
        return {"code": WORKER_OUT_OF_MEMORY, "message": "The worker ran out of memory", "log": stderr_tail}
    return {
        "code": WORKER_CRASHED,
        "message": f"The worker ended with code {outcome.returncode} before finishing",
        "returncode": outcome.returncode,
        "log": stderr_tail,
    }


def reported_error(payload: dict[str, Any]) -> dict[str, Any]:
    """Build the error payload of an ``error`` message, secrets masked.

    Args:
        payload: Fields of the message.

    Returns:
        The error payload, with ``code`` set (``worker_out_of_memory`` when the text says so).
    """
    masked: dict[str, Any] = mask_value(payload)
    texts = [str(masked.get("message", "")), str(masked.get("error", ""))]
    default_code = WORKER_OUT_OF_MEMORY if out_of_memory(*texts) else WORKER_ERROR
    return {**masked, "code": str(masked.get("code", default_code))}


class ActivityRunner:
    """Starts, follows, cancels and finishes activities for the server process."""

    def __init__(
        self,
        scheduler: Scheduler,
        kinds: KindRegistry,
        events: EventSink,
        activities_dir: Path,
        *,
        recorder: EventRecorder | None = None,
        options: RunnerOptions | None = None,
        launch: Launch = launch_worker,
    ) -> None:
        """Create a stopped runner.

        Args:
            scheduler: Decides what may run.
            kinds: Worker definition of each activity kind.
            events: Where live events are published.
            activities_dir: Parent folder of the activity folders.
            recorder: Durable event log; progress events are not recorded.
            options: Tunable parts.
            launch: Function that starts a worker (``launch_worker``; replaceable in tests).
        """
        self.scheduler = scheduler
        self.kinds = kinds
        self._events = events
        self._activities_dir = activities_dir
        self._recorder = recorder
        self._options = options or RunnerOptions()
        self._launch = launch
        self._lock = threading.Lock()
        self._idle = threading.Condition(self._lock)  # notified when an activity leaves ``_finishing``
        self._finalisers: dict[str, Finaliser] = {}
        self._runs: dict[str, RunState] = {}
        self._finishing: set[str] = set()
        self._submit_lock = threading.Lock()
        self._cascade_lock = threading.Lock()  # one snapshot-change-diff of the idle activities at a time
        self._wake = threading.Event()
        self._stopping = threading.Event()
        self._thread: threading.Thread | None = None

    @property
    def running_ids(self) -> list[str]:
        """Return the activities whose worker the runner follows.

        Returns:
            Sorted identifiers.
        """
        with self._lock:
            return sorted(self._runs)

    def start(self) -> list[Activity]:
        """Recover from the previous process, then start the scheduling thread.

        Returns:
            The activities that became interrupted.
        """
        recovered = self._interrupt_running()
        self._stopping.clear()
        self._thread = threading.Thread(target=self._loop, name="vwb-activity-runner", daemon=True)
        self._thread.start()
        return recovered

    def stop(self) -> list[Activity]:
        """Stop scheduling, kill running workers and mark their activities interrupted.

        The waits for the scheduling thread, the workers and the finalisers share one ``stop_wait``
        deadline. A finaliser that outlasts it is left behind: its activity ends interrupted and the
        late result is ignored.

        Returns:
            The activities that became interrupted.
        """
        deadline = time.monotonic() + self._options.stop_wait
        self._stopping.set()
        self._wake.set()
        if self._thread is not None:
            self._thread.join(max(0.0, deadline - time.monotonic()))
            self._thread = None
        with self._lock:
            runs = list(self._runs.values())
            self._runs.clear()
        workers = [run.worker for run in runs if run.worker is not None]
        for run in runs:
            run.progress.discard()
        for worker in workers:
            worker.kill(KillReason.REQUESTED)
        for worker in workers:
            worker.wait(max(0.0, deadline - time.monotonic()))
        with self._idle:  # let activities that are being finalised end properly
            self._idle.wait_for(lambda: not self._finishing, max(0.0, deadline - time.monotonic()))
        return self._interrupt_running()

    def register_finaliser(self, kind: str, finaliser: Finaliser) -> None:
        """Run a server-side step for a kind after its worker said ``done``.

        Args:
            kind: Registered kind name.
            finaliser: Receives the activity and the worker result (``{}`` when there was none) and
                returns the result to store; raising ends the activity failed.
        """
        self._finalisers[kind] = finaliser

    def wake(self) -> None:
        """Ask the scheduling thread to look for runnable activities now."""
        self._wake.set()

    def submit(
        self,
        kind: str,
        params: dict[str, Any] | None = None,
        *,
        project_id: str | None = None,
        priority: ActivityPriority = ActivityPriority.NORMAL,
        after: str | None = None,
        large_input: Mapping[str, Any] | None = None,
    ) -> Activity:
        """Queue a new activity of a registered kind.

        Args:
            kind: Registered kind name.
            params: Parameters passed to the worker (stored in the database).
            project_id: Project it belongs to, if any.
            priority: Scheduling priority.
            after: Identifier of an activity that must finish first.
            large_input: More worker parameters that are too big for the database; they are written
                to ``input.json`` in the activity folder before the activity can start, and the
                worker merges them into its parameters.

        Returns:
            The waiting activity.
        """
        definition = self.kinds.get(kind)
        stored = params if large_input is None else {**(params or {}), INPUT_FILE_PARAM: INPUT_FILE_NAME}
        with self._submit_lock:  # the runner cannot start it before "created" is published
            activity = self._submit_and_publish(kind, definition, stored, project_id, priority, after)
            if large_input is not None:
                self._store_input(activity, large_input)
        self.wake()
        return activity

    def _store_input(self, activity: Activity, document: Mapping[str, Any]) -> None:
        """Write the large input of a new activity; when that fails the activity is cancelled.

        Args:
            activity: The waiting activity (caller holds the submit lock).
            document: Input parameters of the worker.

        Raises:
            OSError: When the file cannot be written (the activity is cancelled first).
        """
        try:
            write_input(self._activities_dir / activity.id, document)
        except OSError:
            self.scheduler.cancel(activity.id)
            raise

    def _submit_and_publish(
        self,
        kind: str,
        definition: WorkerKind,
        params: dict[str, Any] | None,
        project_id: str | None,
        priority: ActivityPriority,
        after: str | None,
    ) -> Activity:
        """Persist a new activity and publish ``created`` and ``queued`` (caller holds the submit lock).

        Args:
            kind: Registered kind name.
            definition: Worker definition of the kind.
            params: Parameters passed to the worker.
            project_id: Project it belongs to, if any.
            priority: Scheduling priority.
            after: Identifier of an activity that must finish first.

        Returns:
            The waiting activity.
        """
        activity = self.scheduler.submit(
            kind,
            definition.needs,
            project_id=project_id,
            priority=priority,
            supports_gpu=definition.supports_gpu,
            after=after,
            resumable=definition.resumable,
            params=params,
        )
        self._publish(CREATED, activity)
        self._publish(QUEUED, activity)
        return activity

    def get(self, activity_id: str) -> Activity:
        """Read an activity.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The activity.
        """
        return self.scheduler.get(activity_id)

    def cancel(self, activity_id: str) -> Activity:
        """Cancel an activity; a running one is asked to stop and ends when its worker exits.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The updated activity.

        Raises:
            ActivityError: With ``FINISHING`` while the server applies the result of the worker.
        """
        with self._lock:
            if activity_id in self._finishing:
                raise ActivityError(
                    ActivityErrorCode.FINISHING,
                    f"activity {activity_id} is being finished and cannot be cancelled",
                )
        with self._cascade_lock:
            idle = self._idle_ids()
            activity = self.scheduler.cancel(activity_id)
            if activity.status is not ActivityStatus.RUNNING:
                self._publish(CANCELLED, activity)
                self._publish_cascade(idle - {activity_id})
        if activity.status is ActivityStatus.RUNNING:
            with self._lock:
                run = self._runs.get(activity_id)
                worker = None if run is None else run.worker
            if worker is not None:
                worker.request_cancel()
            return activity
        self.wake()
        return activity

    def move(self, activity_id: str, position: int, queue: str | None = None) -> Activity:
        """Move a waiting activity inside its queue.

        Args:
            activity_id: Identifier of the activity.
            position: Zero-based place among the waiting activities of the queue.
            queue: Target queue named by the client; must be the activity's queue.

        Returns:
            The moved activity.
        """
        activity = self.scheduler.move(activity_id, position, queue=queue)
        self._publish(MOVED, activity)
        self.wake()
        return activity

    def resume(self, activity_id: str) -> Activity:
        """Put an interrupted activity, or a cancelled one that keeps progress, back in its queue.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The waiting activity.
        """
        activity = self.scheduler.resume(activity_id)
        self._publish(QUEUED, activity)
        self.wake()
        return activity

    def discard(self, activity_id: str) -> Activity:
        """Give up an interrupted activity.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The cancelled activity.
        """
        with self._cascade_lock:
            idle = self._idle_ids()
            activity = self.scheduler.discard(activity_id)
            self._publish(CANCELLED, activity)
            self._publish_cascade(idle - {activity_id})
        self.wake()
        return activity

    def start_runnable(self) -> list[Activity]:
        """Start every activity the scheduler allows now.

        Returns:
            The activities whose worker was started.
        """
        started: list[Activity] = []
        with self._submit_lock:
            runnable = self.scheduler.next_runnable()
        for activity in runnable:
            if self._stopping.is_set():
                break
            launched = self._launch_one(activity)
            if launched is not None:
                started.append(launched)
        return started

    def _interrupt_running(self) -> list[Activity]:
        """End activities still marked running whose worker is gone.

        One whose cancel was requested becomes cancelled (it must never run again); the others
        become interrupted and wait for Resume or Discard.

        Returns:
            The activities that became interrupted.
        """
        for activity in self.scheduler.list_activities(statuses=(ActivityStatus.RUNNING,)):
            if activity.cancel_requested:
                self._finish(activity.id, ActivityStatus.CANCELLED, None)
        interrupted = self.scheduler.recover_after_restart()
        for activity in interrupted:
            self._publish(INTERRUPTED, activity)
        return interrupted

    def _loop(self) -> None:
        """Start runnable activities whenever woken up, until stopped (scheduling thread)."""
        while not self._stopping.is_set():
            self._wake.clear()
            try:
                self.reconcile()
                self.start_runnable()
            except Exception:
                LOGGER.exception("could not start runnable activities")
            self._wake.wait(self._options.wake_interval)

    def reconcile(self) -> list[str]:
        """Fail activities marked running that no worker of this runner follows any more.

        This happens when finishing an activity failed for an unexpected reason (database error,
        disk full); without it the activity would hold its queue slot until the next restart.

        Returns:
            Identifiers of the activities failed.
        """
        with self._lock:
            followed = set(self._runs) | self._finishing
        stranded = [
            activity.id
            for activity in self.scheduler.list_activities(statuses=(ActivityStatus.RUNNING,))
            if activity.id not in followed
        ]
        for activity_id in stranded:
            LOGGER.warning("activity %s was running without a worker; marking it failed", activity_id)
            self._finish(
                activity_id,
                ActivityStatus.FAILED,
                {"code": WORKER_INTERNAL, "message": "The activity lost its worker."},
            )
        return stranded

    def _launch_one(self, waiting: Activity) -> Activity | None:
        """Mark one activity running and start its worker.

        Args:
            waiting: Runnable activity.

        Returns:
            The running activity, or ``None`` when it could not be started.
        """
        try:
            definition = self.kinds.get(waiting.kind)
            activity = self.scheduler.start(waiting.id)
        except ActivityError as error:
            if error.code is ActivityErrorCode.UNKNOWN_KIND:
                self._fail_waiting(waiting, {"code": str(error.code), "message": error.message})
            else:
                LOGGER.debug("activity %s not started: %s", waiting.id, error.message)
            return None
        progress = ProgressCoalescer(
            partial(self._write_progress, activity.id), self._options.progress_interval
        )
        run = RunState(activity.id, self._activities_dir / activity.id, progress)
        with self._lock:
            self._runs[activity.id] = run
        try:
            self._publish(STARTED, activity)
            worker = self._launch(
                activity.id,
                run.activity_dir,
                {"kind": activity.kind, "params": activity.params},
                list(definition.entry),
                on_message=lambda message: self._on_message(run, message),
                on_exit=lambda outcome: self._on_exit(run, outcome),
                interpreter=self._options.interpreter,
                settings=self._options.launcher_settings,
                env=dict(self._options.worker_env),
            )
        except Exception as error:
            LOGGER.exception("could not launch the worker of activity %s", activity.id)
            with self._lock:
                self._runs.pop(activity.id, None)
            run.progress.discard()
            message = mask_secrets(f"Could not start the worker: {error}")
            self._finish(
                activity.id, ActivityStatus.FAILED, {"code": WORKER_LAUNCH_FAILED, "message": message}
            )
            return None
        with self._lock:
            if self._runs.get(activity.id) is run:
                run.worker = worker
            stopping = self._stopping.is_set()
        if stopping:
            LOGGER.warning("the runner is stopping: killing the worker of activity %s", activity.id)
            worker.kill(KillReason.REQUESTED)
            return None
        if self.scheduler.get(activity.id).cancel_requested:
            worker.request_cancel()
        return activity

    def _fail_waiting(self, activity: Activity, error: dict[str, Any]) -> None:
        """Fail a waiting activity that can never start (its kind is not registered).

        Args:
            activity: Waiting activity.
            error: Error payload.
        """
        self.scheduler.start(activity.id)
        self._finish(activity.id, ActivityStatus.FAILED, error)

    def _on_message(self, run: RunState, message: WorkerMessage) -> None:
        """Handle one worker message (reader thread).

        Args:
            run: State of the run.
            message: Validated message.
        """
        payload = message.payload
        if message.type is MessageType.PROGRESS:
            run.progress.offer(float(payload["progress"]), mask_secrets(str(payload.get("message", ""))))
        elif message.type in (MessageType.LOG, MessageType.WARNING):
            text = mask_secrets(str(payload["message"]))
            self._publish_log(run.activity_id, {"level": str(message.type), "message": text})
        elif message.type is MessageType.EPOCH:
            metrics = mask_value({key: value for key, value in payload.items() if key != "epoch"})
            epoch = payload["epoch"]
            self._publish_log(
                run.activity_id,
                {"level": "epoch", "message": f"Epoch {epoch}", "epoch": epoch, "metrics": metrics},
            )
        elif message.type is MessageType.ITEM:
            summary = payload["item"]
            text = mask_secrets(f"Item {summary['item_id']}: {summary.get('status', 'processed')}")
            self._publish_log(
                run.activity_id, {"level": "item", "message": text, "item_id": summary["item_id"]}
            )
        elif message.type is MessageType.RESULT:
            run.result = mask_value(payload["result"])
        elif message.type is MessageType.DONE:
            run.done = True
        elif message.type is MessageType.ERROR:
            run.error = reported_error(payload)

    def _write_progress(self, activity_id: str, progress: float, message: str) -> None:
        """Store and publish the progress of a running activity (called by the coalescer).

        Args:
            activity_id: Identifier of the activity.
            progress: Fraction done.
            message: Status text; empty keeps the current one.
        """
        try:
            activity = self.scheduler.report_progress(activity_id, progress, message or None)
        except ActivityError as error:
            LOGGER.debug("progress of activity %s ignored: %s", activity_id, error.message)
            return
        data = {"progress": activity.progress, "message": activity.message, "queue": activity.queue}
        self._events.publish(PROGRESS, data, activity.id)

    def _on_exit(self, run: RunState, outcome: WorkerExit) -> None:
        """Finish the activity of a worker that ended (reader thread).

        Args:
            run: State of the run.
            outcome: How the process ended.
        """
        with self._lock:
            if self._runs.get(run.activity_id) is not run or self._stopping.is_set():
                run.progress.discard()
                return
            del self._runs[run.activity_id]
            self._finishing.add(run.activity_id)
        run.progress.close()
        if run.done:
            self._finish_done(run)
        elif outcome.cancel_requested:
            self._finish(run.activity_id, ActivityStatus.CANCELLED, None)
        elif run.error is not None:
            self._finish(run.activity_id, ActivityStatus.FAILED, run.error)
        else:
            tail = log_tail(run.activity_dir / STDERR_FILE_NAME)
            self._finish(run.activity_id, ActivityStatus.FAILED, crash_error(outcome, tail))

    def _finish_done(self, run: RunState) -> None:
        """Finish an activity whose worker said ``done``, applying its kind's finaliser first.

        Args:
            run: State of the run (already out of ``_runs`` and in ``_finishing``).
        """
        status, payload = ActivityStatus.DONE, run.result
        try:
            activity = self.scheduler.get(run.activity_id)
            finaliser = self._finalisers.get(activity.kind)
            if finaliser is not None:
                payload = mask_value(finaliser(activity, dict(run.result or {})))
        except Exception as error:
            LOGGER.warning("could not apply the result of activity %s", run.activity_id, exc_info=True)
            status, payload = ActivityStatus.FAILED, finalise_error(error)
        self._finish(run.activity_id, status, payload)

    def _finish(self, activity_id: str, status: ActivityStatus, payload: dict[str, Any] | None) -> None:
        """Move a running activity to its final state, publish it and wake the scheduler.

        Args:
            activity_id: Identifier of the activity.
            status: ``DONE``, ``FAILED`` or ``CANCELLED``.
            payload: Result for ``DONE``, error for ``FAILED``.
        """
        try:
            self._finish_now(activity_id, status, payload)
        except Exception:
            # Left running: ``reconcile`` fails it on the next scheduling pass.
            LOGGER.exception("could not finish activity %s", activity_id)
        finally:
            with self._idle:
                self._finishing.discard(activity_id)
                self._idle.notify_all()

    def _finish_now(self, activity_id: str, status: ActivityStatus, payload: dict[str, Any] | None) -> None:
        """Apply the final state of an activity; unexpected errors reach the caller.

        Args:
            activity_id: Identifier of the activity.
            status: ``DONE``, ``FAILED`` or ``CANCELLED``.
            payload: Result for ``DONE``, error for ``FAILED``.
        """
        with self._cascade_lock:
            idle = self._idle_ids()
            try:
                if status is ActivityStatus.DONE:
                    activity = self.scheduler.complete(activity_id, payload)
                    event_type = DONE
                elif status is ActivityStatus.CANCELLED:
                    activity = self.scheduler.confirm_cancelled(activity_id)
                    event_type = CANCELLED
                else:
                    activity = self.scheduler.fail(activity_id, payload or {})
                    event_type = FAILED
            except ActivityError as error:
                LOGGER.warning("could not finish activity %s: %s", activity_id, error.message)
                return
            self._publish(event_type, activity)
            self._publish_cascade(idle)
        self.wake()

    def _idle_ids(self) -> set[str]:
        """List the waiting and interrupted activities (to spot cascaded cancels afterwards).

        Returns:
            Their identifiers.
        """
        return {
            activity.id for activity in self.scheduler.list_activities(statuses=CANCELLABLE_IDLE_STATUSES)
        }

    def _publish_cascade(self, idle_before: Collection[str]) -> None:
        """Publish ``cancelled`` for idle activities that a cancel or failure cascaded to.

        Args:
            idle_before: Identifiers of the idle activities before the change.
        """
        for activity_id in sorted(set(idle_before) - self._idle_ids()):
            activity = self.scheduler.get(activity_id)
            if activity.status is ActivityStatus.CANCELLED:
                self._publish(CANCELLED, activity)

    def _publish_log(self, activity_id: str, data: dict[str, Any]) -> None:
        """Publish and record a log line of an activity.

        Args:
            activity_id: Identifier of the activity.
            data: Log payload.
        """
        self._events.publish(LOG, data, activity_id)
        if self._recorder is not None:
            self._recorder.append(LOG, data, activity_id, None)

    def _publish(self, event_type: str, activity: Activity) -> None:
        """Publish and record a change of an activity, with its full state.

        Args:
            event_type: Event type.
            activity: Activity after the change.
        """
        data = activity_to_dict(activity)
        self._events.publish(event_type, data, activity.id)
        if self._recorder is not None:
            self._recorder.append(event_type, data, activity.id, activity.project_id)
