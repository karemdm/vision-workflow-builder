"""The release model: start each block run once every upstream run is done, and settle runs as activities end.

``Activity.after`` holds one id, so the orchestrator holds multi-input runs itself
(docs/design/10-project-pipeline.md §5.4, docs/design/13-slice1-contracts.md §4):

- a block run is submitted only when every upstream run is ``done``; until then it is ``waiting_deps``;
- when an activity ends (``OrchestratingEventSink``), its block run takes the matching state; on ``done``
  the waiting runs whose upstreams are now all done become ``queued`` and are submitted;
- a run that fails or is cancelled stops only its downstream part: the waiting runs that depend on it,
  directly or not, end ``cancelled`` with ``upstream_failed`` or ``upstream_cancelled``; other branches
  go on;
- cancelling a run that holds no activity cancels it at once; a run with an activity asks the runner to
  cancel it, and the ``activity.cancelled`` event settles the run;
- each change recomputes the state of the pipeline runs it touched; Stop stores
  ``pipeline_runs.stop_requested_at`` in the write that cancels, so the run ends ``cancelled``;
- the start and progress of a block run's activity are published as ``block_run.updated``
  (``orchestration/live_events.py``); state changes are published by the recorder on commit.

All work runs on one orchestrator thread fed by a queue, never on the runner thread that publishes events.
Database writes go through the single writer; activity submits happen between two writes (row first,
then the activity, then its id, 13 §4), never inside one. How a block run becomes an activity is the job
of its ``BlockService`` (``pipeline/launch.py``); the Import and Predict services plug in later.
"""

import logging
import queue
import threading
from collections.abc import Callable, Iterable, Mapping
from concurrent.futures import Future
from enum import StrEnum
from functools import partial
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.activities.runner import WORKER_ERROR, EventSink
from vision_workflow_builder.core.errors import INTERNAL_ERROR, AppError
from vision_workflow_builder.orchestration.event_sink import ActivityUpdate, TerminalEvent
from vision_workflow_builder.orchestration.fingerprints import seal_fingerprint
from vision_workflow_builder.orchestration.live_events import BLOCK_RUN_UPDATED, running_update
from vision_workflow_builder.orchestration.reconcile import (
    ENDED_STATUSES,
    ReconcileAction,
    ReconcileStep,
    plan_reconcile,
)
from vision_workflow_builder.orchestration.run_files import (
    ArtifactLocation,
    ArtifactRole,
    read_run_input,
    record_artifact,
    refresh_sizes,
)
from vision_workflow_builder.pipeline.launch import (
    BLOCK_RUN_PARAM,
    BlockOutcome,
    BlockService,
    LaunchRequest,
    UpstreamRun,
)
from vision_workflow_builder.pipeline.run_states import (
    ACTIVE_BLOCK_RUN_STATES,
    INTERRUPTED,
    BlockRunKind,
    BlockRunState,
    PipelineRunState,
    can_move,
    check_move,
    pipeline_run_state,
    state_for_activity,
)
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.run_tables import BlockRun, BlockRunInput, PipelineRun
from vision_workflow_builder.storage.writer import WriterQueue

LOGGER = logging.getLogger(__name__)
UPSTREAM_FAILED = "upstream_failed"
UPSTREAM_CANCELLED = "upstream_cancelled"
INPUT_NOT_READY = "input_not_ready"
ORPHANED = "orphaned"
BLOCK_NOT_RUNNABLE = "block_not_runnable"
RUN_ERROR_MESSAGES: Mapping[str, str] = {
    INTERRUPTED: "The server stopped while this block was running",
    ORPHANED: "The block run lost its activity and could not be submitted again",
    UPSTREAM_FAILED: "Not run: an upstream block failed",
    UPSTREAM_CANCELLED: "Not run: an upstream block was cancelled",
    INPUT_NOT_READY: "Not run: an upstream block has no output",
    BLOCK_NOT_RUNNABLE: "This block cannot run in this version of the application",
    INTERNAL_ERROR: "Unexpected server error",
}
"""English messages of the error codes the orchestrator stores on block runs (the UI translates the code)."""

ActivityCanceller = Callable[[str], object]
"""Asks the runner to cancel an activity (``ActivityRunner.cancel``)."""


class Readiness(StrEnum):
    """Whether a waiting block run can start."""

    READY = "ready"
    WAITING = "waiting"
    BLOCKED = "blocked"


def run_error(
    code: str, params: Mapping[str, Any] | None = None, message: str | None = None
) -> dict[str, Any]:
    """Build the ``error`` value of a block run.

    Args:
        code: Error code.
        params: Values for the translated message.
        message: English message; the orchestrator's own message for the code by default.

    Returns:
        ``{code, message, params}`` (13 §2.4).
    """
    return {
        "code": code,
        "message": message or RUN_ERROR_MESSAGES.get(code, code),
        "params": dict(params or {}),
    }


def refusal_error(error: AppError) -> dict[str, Any]:
    """Turn a refusal of a block service into the ``error`` value of its block run.

    Args:
        error: The refusal.

    Returns:
        Its code, English detail and params.
    """
    return run_error(error.code, error.params, error.detail)


def activity_error(activity: Mapping[str, Any]) -> dict[str, Any]:
    """Copy the error of a failed activity onto its block run.

    Args:
        activity: The activity as JSON values.

    Returns:
        Its coded error, ``worker_error`` when it carries none.
    """
    error = activity.get("error")
    error = error if isinstance(error, Mapping) else {}
    params = error.get("params")
    code = str(error.get("code") or WORKER_ERROR)
    return run_error(code, params if isinstance(params, Mapping) else None, str(error.get("message") or code))


def blocked_error(upstream: BlockRun | None) -> dict[str, Any]:
    """Explain why a downstream run will not run.

    Args:
        upstream: The upstream run that ended without output, or ``None`` when its row is gone.

    Returns:
        ``upstream_failed`` or ``upstream_cancelled`` naming the upstream block, else ``input_not_ready``.
    """
    if upstream is None:
        return run_error(INPUT_NOT_READY)
    codes = {BlockRunState.FAILED: UPSTREAM_FAILED, BlockRunState.CANCELLED: UPSTREAM_CANCELLED}
    return run_error(
        codes.get(BlockRunState(upstream.state), INPUT_NOT_READY), {"block_id": upstream.block_id}
    )


def upstream_links(session: Session, block_run_id: str) -> list[tuple[BlockRunInput, BlockRun | None]]:
    """List the resolved inputs of a block run with their upstream runs.

    Args:
        session: Open session.
        block_run_id: The block run.

    Returns:
        ``(input row, upstream run)`` pairs in input order; the run is ``None`` when its row is gone.
    """
    links = session.scalars(
        select(BlockRunInput).where(BlockRunInput.block_run_id == block_run_id).order_by(BlockRunInput.id)
    )
    return [
        (
            link,
            None if link.upstream_block_run_id is None else session.get(BlockRun, link.upstream_block_run_id),
        )
        for link in links
    ]


def readiness(session: Session, block_run_id: str) -> tuple[Readiness, BlockRun | None]:
    """Tell whether every upstream run of a block run is done.

    Args:
        session: Open session.
        block_run_id: The block run.

    Returns:
        ``ready`` when all are done (or there are none); ``waiting`` while one is still active;
        ``blocked`` with the upstream run that ended without output (``None`` when its row is gone).
    """
    waiting = False
    for _link, upstream in upstream_links(session, block_run_id):
        if upstream is None:
            return Readiness.BLOCKED, None
        state = BlockRunState(upstream.state)
        if state in ACTIVE_BLOCK_RUN_STATES:
            waiting = True
        elif state != BlockRunState.DONE:
            return Readiness.BLOCKED, upstream
    return (Readiness.WAITING if waiting else Readiness.READY), None


def waiting_dependents(session: Session, block_run_id: str) -> list[BlockRun]:
    """List the waiting runs that take a block run as an input.

    Args:
        session: Open session.
        block_run_id: The upstream run.

    Returns:
        Dependent runs in ``waiting_deps``, oldest first.
    """
    dependent_ids = select(BlockRunInput.block_run_id).where(
        BlockRunInput.upstream_block_run_id == block_run_id
    )
    return list(
        session.scalars(
            select(BlockRun)
            .where(BlockRun.id.in_(dependent_ids), BlockRun.state == BlockRunState.WAITING_DEPS.value)
            .order_by(BlockRun.created_at, BlockRun.id)
        )
    )


def move(block_run: BlockRun, target: BlockRunState, error: Mapping[str, Any] | None = None) -> None:
    """Move a block run to another state along the transition table.

    Args:
        block_run: The row.
        target: The new state.
        error: Stored as its ``error`` when given.

    Raises:
        AppError: With ``block_run_invalid_transition`` when the table refuses the move.
    """
    check_move(BlockRunState(block_run.state), target)
    block_run.state = target.value
    if target not in ACTIVE_BLOCK_RUN_STATES:
        block_run.finished_at = utc_now()
    if error is not None:
        block_run.error = dict(error)


def pipeline_ids(*rows: BlockRun) -> set[str]:
    """Collect the pipeline runs some block runs belong to.

    Args:
        *rows: Block runs.

    Returns:
        Their pipeline run ids, without the runs that belong to none.
    """
    return {row.pipeline_run_id for row in rows if row.pipeline_run_id is not None}


def stop_downstream(session: Session, root_id: str, error: Mapping[str, Any]) -> set[str]:
    """Cancel every waiting run downstream of a run that ended without output.

    Args:
        session: Open write session.
        root_id: The run that failed or was cancelled.
        error: Stored on each stopped run (it names the root's block).

    Returns:
        The pipeline runs touched.
    """
    touched: set[str] = set()
    frontier = [root_id]
    while frontier:
        for row in waiting_dependents(session, frontier.pop()):
            move(row, BlockRunState.CANCELLED, error)
            session.flush()
            touched |= pipeline_ids(row)
            frontier.append(row.id)
    return touched


def release_one(session: Session, block_run: BlockRun) -> tuple[list[str], set[str]]:
    """Queue a waiting run whose upstreams are all done, or stop it when one ended without output.

    A queued run has its fingerprint sealed in the same write (``orchestration/fingerprints.py``).

    Args:
        session: Open write session.
        block_run: A run in ``waiting_deps``.

    Returns:
        The ids to submit (the run itself when it was queued) and the pipeline runs touched.
    """
    state, blocker = readiness(session, block_run.id)
    if state == Readiness.WAITING:
        return [], set()
    if state == Readiness.READY:
        move(block_run, BlockRunState.QUEUED)
        seal_fingerprint(session, block_run)
        session.flush()
        return [block_run.id], pipeline_ids(block_run)
    error = blocked_error(blocker)
    move(block_run, BlockRunState.CANCELLED, error)
    session.flush()
    return [], pipeline_ids(block_run) | stop_downstream(session, block_run.id, error)


def recompute_pipeline_runs(session: Session, ids: Iterable[str]) -> None:
    """Recompute the state of running pipeline runs from their block runs (13 §4).

    Args:
        session: Open write session.
        ids: Pipeline runs to look at; finished ones are left as they are.
    """
    session.flush()
    for pipeline_run_id in sorted(set(ids)):
        run = session.get(PipelineRun, pipeline_run_id)
        if run is None or run.state != PipelineRunState.RUNNING.value:
            continue
        states = session.scalars(select(BlockRun.state).where(BlockRun.pipeline_run_id == pipeline_run_id))
        new_state = pipeline_run_state(
            (BlockRunState(state) for state in states), stopped=run.stop_requested_at is not None
        )
        if new_state != PipelineRunState.RUNNING:
            run.state = new_state.value
            run.finished_at = utc_now()


def recompute_open_pipeline_runs(session: Session) -> None:
    """Recompute every running pipeline run (end of reconcile).

    Args:
        session: Open write session.
    """
    ids = session.scalars(select(PipelineRun.id).where(PipelineRun.state == PipelineRunState.RUNNING.value))
    recompute_pipeline_runs(session, list(ids))


def settle_block_run(
    session: Session,
    *,
    block_run_id: str,
    activity_id: str,
    target: BlockRunState,
    error: Mapping[str, Any] | None,
    outcome: BlockOutcome | None,
    workspace: Path,
) -> list[str]:
    """Apply the end of a block run's activity, then release or stop its downstream runs (writer task).

    Args:
        session: Write session.
        block_run_id: The block run.
        activity_id: The activity that ended; a run linked to another activity is left alone.
        target: The run's new state.
        error: Its error, when it did not succeed.
        outcome: What a done run produced.
        workspace: Workspace folder (artifact paths and sizes).

    Returns:
        The downstream runs that became ``queued`` and must be submitted; empty when the end was
        already applied (a replayed event).
    """
    row = session.get(BlockRun, block_run_id)
    if row is None or row.activity_id not in (None, activity_id):
        return []
    if not can_move(BlockRunState(row.state), target):
        return []
    row.activity_id = activity_id
    move(row, target, error)
    touched = pipeline_ids(row)
    ready: list[str] = []
    if target == BlockRunState.DONE:
        if outcome is not None:
            row.outputs = dict(outcome.outputs)
            for path in outcome.output_paths:
                record_artifact(
                    session, workspace, row.id, ArtifactRole.OUTPUT, ArtifactLocation.ACTIVITY, path
                )
            session.flush()
        refresh_sizes(session, workspace, row)
        for dependent in waiting_dependents(session, row.id):
            queued, more = release_one(session, dependent)
            ready += queued
            touched |= more
    else:
        session.flush()
        touched |= stop_downstream(session, row.id, blocked_error(row))
    recompute_pipeline_runs(session, touched)
    return ready


def link_activity(session: Session, *, block_run_id: str, activity_id: str) -> bool:
    """Store the activity a queued block run was submitted as (writer task).

    Args:
        session: Write session.
        block_run_id: The block run.
        activity_id: Its activity.

    Returns:
        ``False`` when the run is no longer queued or holds another activity, so the new activity is
        not wanted.
    """
    row = session.get(BlockRun, block_run_id)
    if row is None or row.state != BlockRunState.QUEUED.value or row.activity_id not in (None, activity_id):
        return False
    row.activity_id = activity_id
    return True


def fail_block_run(session: Session, *, block_run_id: str, error: Mapping[str, Any]) -> bool:
    """End a block run that could not be submitted, and stop its downstream runs (writer task).

    Args:
        session: Write session.
        block_run_id: A run in ``queued`` or ``waiting_deps``.
        error: Why it failed.

    Returns:
        ``False`` when the run had already moved on.
    """
    row = session.get(BlockRun, block_run_id)
    if row is None or not can_move(BlockRunState(row.state), BlockRunState.FAILED):
        return False
    move(row, BlockRunState.FAILED, error)
    session.flush()
    recompute_pipeline_runs(session, pipeline_ids(row) | stop_downstream(session, row.id, blocked_error(row)))
    return True


def release_block_runs(session: Session, *, block_run_ids: Iterable[str]) -> list[str]:
    """Queue the waiting runs that can start and list every queued run still to submit (writer task).

    Args:
        session: Write session.
        block_run_ids: Runs to look at, in order.

    Returns:
        Runs in ``queued`` without an activity, to submit in order.
    """
    ready: list[str] = []
    touched: set[str] = set()
    for block_run_id in block_run_ids:
        row = session.get(BlockRun, block_run_id)
        if row is None:
            continue
        if row.state == BlockRunState.QUEUED.value and row.activity_id is None:
            ready.append(row.id)
        elif row.state == BlockRunState.WAITING_DEPS.value:
            queued, more = release_one(session, row)
            ready += queued
            touched |= more
    recompute_pipeline_runs(session, touched)
    return ready


def cancel_block_runs(session: Session, *, block_run_ids: Iterable[str]) -> list[str]:
    """Cancel the listed runs that hold no activity and their waiting downstream runs (writer task).

    The listed runs end ``cancelled`` without an error; runs downstream of them that were not listed
    end with ``upstream_cancelled``.

    Args:
        session: Write session.
        block_run_ids: Runs to cancel.

    Returns:
        The activities of the listed runs that hold one, for the runner to cancel.
    """
    activity_ids: list[str] = []
    cancelled: list[BlockRun] = []
    for block_run_id in block_run_ids:
        row = session.get(BlockRun, block_run_id)
        if row is None or BlockRunState(row.state) not in ACTIVE_BLOCK_RUN_STATES:
            continue
        if row.activity_id is not None:
            activity_ids.append(row.activity_id)
            continue
        move(row, BlockRunState.CANCELLED)
        cancelled.append(row)
    session.flush()
    touched = pipeline_ids(*cancelled)
    for row in cancelled:
        touched |= stop_downstream(session, row.id, blocked_error(row))
    recompute_pipeline_runs(session, touched)
    return activity_ids


def stop_pipeline_run(session: Session, *, pipeline_run_id: str) -> list[str]:
    """Store Stop on a running pipeline run and cancel its active block runs, in one write (writer task).

    Args:
        session: Write session.
        pipeline_run_id: The pipeline run.

    Returns:
        The activities of its block runs that hold one, for the runner to cancel; empty when the run is
        gone or already finished.
    """
    run = session.get(PipelineRun, pipeline_run_id)
    if run is None or run.state != PipelineRunState.RUNNING.value:
        return []
    if run.stop_requested_at is None:
        run.stop_requested_at = utc_now()
    return cancel_block_runs(session, block_run_ids=pipeline_block_run_ids(session, pipeline_run_id))


def pipeline_block_run_ids(session: Session, pipeline_run_id: str) -> list[str]:
    """List the block runs of a pipeline run, oldest first.

    Args:
        session: Open session.
        pipeline_run_id: The pipeline run.

    Returns:
        Block run ids.
    """
    return list(
        session.scalars(
            select(BlockRun.id)
            .where(BlockRun.pipeline_run_id == pipeline_run_id)
            .order_by(BlockRun.created_at, BlockRun.id)
        )
    )


def load_request(session: Session, workspace: Path, block_run: BlockRun) -> LaunchRequest:
    """Build what a block service needs to submit or collect a block run.

    Args:
        session: Open session.
        workspace: Workspace folder (the run's ``input/input.json``).
        block_run: The block run.

    Returns:
        The request, with the upstream runs whose rows still exist.
    """
    upstream = tuple(
        UpstreamRun(link.port, run.id, run.block_id, run.block_type, dict(run.outputs or {}))
        for link, run in upstream_links(session, block_run.id)
        if run is not None
    )
    try:
        run_input = read_run_input(workspace, block_run)
    except FileNotFoundError:
        run_input = {}
    return LaunchRequest(
        project_id=block_run.project_id,
        block_run_id=block_run.id,
        block_id=block_run.block_id or "",
        block_type=block_run.block_type,
        block_version=block_run.block_version,
        run_input=run_input,
        upstream=upstream,
    )


def find_block_run(session: Session, activity_id: str, payload: Mapping[str, Any]) -> BlockRun | None:
    """Find the block run an activity belongs to.

    Args:
        session: Open session.
        activity_id: The activity.
        payload: The activity as JSON values; its params carry the block run id (13 §4, linking).

    Returns:
        The block run (not an action row), or ``None`` when the activity is not a block run's.
    """
    params = payload.get("params")
    block_run_id = params.get(BLOCK_RUN_PARAM) if isinstance(params, Mapping) else None
    row = session.get(BlockRun, block_run_id) if isinstance(block_run_id, str) else None
    if row is None:
        row = session.scalars(select(BlockRun).where(BlockRun.activity_id == activity_id)).first()
    return row if row is not None and row.kind == BlockRunKind.BLOCK.value else None


class Orchestrator:
    """Runs the release model on its own thread; every public method enqueues and returns a future."""

    def __init__(
        self,
        session_factory: sessionmaker[Session],
        writer: WriterQueue,
        workspace: Path,
        services: Mapping[str, BlockService],
        cancel_activity: ActivityCanceller,
        events: EventSink | None = None,
    ) -> None:
        """Prepare the orchestrator; call ``start`` to run its thread.

        Args:
            session_factory: Opens read sessions.
            writer: The single database writer.
            workspace: Workspace folder.
            services: Block services by block type; a run of another type fails with
                ``block_not_runnable``.
            cancel_activity: Asks the runner to cancel an activity.
            events: Where the live state of running block runs is published; ``None`` publishes nothing.
        """
        self._session_factory = session_factory
        self._writer = writer
        self._workspace = workspace
        self._services = services
        self._cancel_activity = cancel_activity
        self._events = events
        self._jobs: queue.SimpleQueue[tuple[Callable[[], Any], Future[Any]] | None] = queue.SimpleQueue()
        self._stopping = threading.Event()
        self._thread: threading.Thread | None = None

    @property
    def stopping(self) -> bool:
        """Tell whether ``stop`` was called: jobs still run, new activities are no longer submitted.

        Returns:
            ``True`` from ``stop`` until the next ``start``.
        """
        return self._stopping.is_set()

    def start(self) -> None:
        """Start the orchestrator thread; jobs enqueued before it run first."""
        self._stopping.clear()
        self._thread = threading.Thread(target=self._loop, name="vwb-orchestrator", daemon=True)
        self._thread.start()

    def stop(self, timeout: float | None = None) -> None:
        """Finish the jobs already enqueued, without submitting new activities, then end the thread.

        Runs released meanwhile stay ``queued`` without an activity; reconcile submits them at the
        next start.

        Args:
            timeout: Seconds to wait for the thread; ``None`` waits until it ends.
        """
        if self._thread is None:
            return
        self._stopping.set()
        self._jobs.put(None)
        self._thread.join(timeout)
        self._thread = None

    def notify(self, event: TerminalEvent) -> Future[list[str]]:
        """Enqueue the end of an activity (the handler of ``OrchestratingEventSink``).

        Args:
            event: The terminal event.

        Returns:
            A future of the downstream runs it released.
        """
        return self._enqueue(partial(self._on_terminal, event.activity_id, event.status, event.payload))

    def notify_update(self, update: ActivityUpdate) -> Future[bool]:
        """Enqueue the start or progress of an activity (the update handler of ``OrchestratingEventSink``).

        Args:
            update: The start or progress.

        Returns:
            A future telling whether a ``block_run.updated`` was published.
        """
        return self._enqueue(partial(self._on_update, update.activity_id, update.payload))

    def release(self, pipeline_run_id: str) -> Future[list[str]]:
        """Enqueue the start of a pipeline run whose block runs were written ``queued`` or ``waiting_deps``.

        Args:
            pipeline_run_id: The pipeline run.

        Returns:
            A future of the block runs it submitted.
        """
        return self._enqueue(partial(self._release, pipeline_run_id))

    def cancel_block_run(self, block_run_id: str) -> Future[list[str]]:
        """Enqueue the cancel of one block run.

        Args:
            block_run_id: The block run.

        Returns:
            A future of the activities the runner was asked to cancel.
        """
        return self._enqueue(partial(self._cancel, [block_run_id]))

    def cancel_pipeline_run(self, pipeline_run_id: str) -> Future[list[str]]:
        """Enqueue Stop of a pipeline run: every waiting run ends, every activity is asked to cancel.

        Args:
            pipeline_run_id: The pipeline run.

        Returns:
            A future of the activities the runner was asked to cancel.
        """
        return self._enqueue(partial(self._cancel_pipeline_run, pipeline_run_id))

    def reconcile(self) -> Future[list[ReconcileStep]]:
        """Enqueue reconcile at start (``orchestration/reconcile.py``).

        Returns:
            A future of the steps carried out.
        """
        return self._enqueue(self._reconcile)

    def flush(self) -> Future[None]:
        """Enqueue nothing, to wait for every job enqueued before.

        Returns:
            A future resolved once the earlier jobs ran.
        """
        return self._enqueue(lambda: None)

    def _enqueue[T](self, function: Callable[[], T]) -> Future[T]:
        """Put a job on the orchestrator queue.

        Args:
            function: The job.

        Returns:
            Its future.
        """
        future: Future[T] = Future()
        self._jobs.put((function, future))
        return future

    def _loop(self) -> None:
        """Run jobs in order until the stop sentinel; a failing job is logged and does not stop the loop."""
        while (item := self._jobs.get()) is not None:
            function, future = item
            try:
                future.set_result(function())
            except Exception as error:
                LOGGER.exception("orchestrator job failed")
                future.set_exception(error)

    def _write[T](self, task: Callable[[Session], T]) -> T:
        """Run a task on the single writer and wait for its commit.

        Args:
            task: The writer task.

        Returns:
            Its result.
        """
        return self._writer.submit(task).result()

    def _on_terminal(self, activity_id: str, status: ActivityStatus, payload: Mapping[str, Any]) -> list[str]:
        """Settle the block run of an activity that ended and submit the runs it released.

        Args:
            activity_id: The activity.
            status: Its final status.
            payload: The activity as JSON values.

        Returns:
            The runs released and submitted.
        """
        with self._session_factory() as session:
            row = find_block_run(session, activity_id, payload)
            if row is None:
                return []
            block_run_id = row.id
            request = load_request(session, self._workspace, row)
        target, code = state_for_activity(status.value)
        error = (
            run_error(code) if code else activity_error(payload) if target == BlockRunState.FAILED else None
        )
        outcome: BlockOutcome | None = None
        if target == BlockRunState.DONE:
            outcome, failure = self._collect(request, payload)
            if failure is not None:
                target, error = BlockRunState.FAILED, failure
        ready = self._write(
            partial(
                settle_block_run,
                block_run_id=block_run_id,
                activity_id=activity_id,
                target=target,
                error=error,
                outcome=outcome,
                workspace=self._workspace,
            )
        )
        for released in ready:
            self._launch(released)
        return ready

    def _on_update(self, activity_id: str, payload: Mapping[str, Any]) -> bool:
        """Publish a block run as ``running`` with the progress of its activity.

        Args:
            activity_id: The activity that started or progressed.
            payload: The event data.

        Returns:
            ``False`` when nothing was published: no sink, not a block run's activity, or the run ended.
        """
        with self._session_factory() as session:
            row = find_block_run(session, activity_id, payload)
            data = None if row is None else running_update(row, payload)
        if data is None or self._events is None:
            return False
        self._events.publish(BLOCK_RUN_UPDATED, data)
        return True

    def _collect(
        self, request: LaunchRequest, payload: Mapping[str, Any]
    ) -> tuple[BlockOutcome | None, dict[str, Any] | None]:
        """Ask the block service what a done run produced.

        Args:
            request: The run.
            payload: The done activity as JSON values.

        Returns:
            The outcome (``None`` without a service: the run keeps empty outputs) and the error that
            fails the run instead, if any.
        """
        service = self._services.get(request.block_type)
        if service is None:
            return None, None
        try:
            return service.collect(request, payload), None
        except AppError as refusal:
            return None, refusal_error(refusal)
        except Exception:
            LOGGER.exception("collecting the outputs of block run %s failed", request.block_run_id)
            return None, run_error(INTERNAL_ERROR)

    def _launch(self, block_run_id: str, fallback_code: str = INTERNAL_ERROR) -> str | None:
        """Submit the activity of a queued block run through its block service.

        Args:
            block_run_id: A run in ``queued`` without an activity.
            fallback_code: Error code when the service fails without a refusal.

        Returns:
            The activity id, or ``None`` when nothing was submitted (stopping, run moved on, refused).
        """
        if self._stopping.is_set():
            return None
        with self._session_factory() as session:
            row = session.get(BlockRun, block_run_id)
            if row is None or row.state != BlockRunState.QUEUED.value or row.activity_id is not None:
                return None
            request = load_request(session, self._workspace, row)
        service = self._services.get(request.block_type)
        activity_id: str | None = None
        error: dict[str, Any] | None = None
        if service is None:
            error = run_error(BLOCK_NOT_RUNNABLE, {"block_type": request.block_type})
        else:
            try:
                activity_id = service.launch(request)
            except AppError as refusal:
                error = refusal_error(refusal)
            except Exception:
                LOGGER.exception("submitting block run %s failed", block_run_id)
                error = run_error(fallback_code)
        if activity_id is None:
            self._write(
                partial(fail_block_run, block_run_id=block_run_id, error=error or run_error(fallback_code))
            )
            return None
        if not self._write(partial(link_activity, block_run_id=block_run_id, activity_id=activity_id)):
            self._cancel_activities([activity_id])
            return None
        return activity_id

    def _release(self, pipeline_run_id: str) -> list[str]:
        """Queue and submit the block runs of a pipeline run that can start.

        Args:
            pipeline_run_id: The pipeline run.

        Returns:
            The runs submitted.
        """
        with self._session_factory() as session:
            ids = pipeline_block_run_ids(session, pipeline_run_id)
        ready = self._write(partial(release_block_runs, block_run_ids=ids))
        return [block_run_id for block_run_id in ready if self._launch(block_run_id) is not None]

    def _cancel(self, block_run_ids: list[str]) -> list[str]:
        """Cancel block runs: those without an activity at once, the others through the runner.

        Args:
            block_run_ids: Runs to cancel.

        Returns:
            The activities the runner was asked to cancel.
        """
        activity_ids = self._write(partial(cancel_block_runs, block_run_ids=block_run_ids))
        self._cancel_activities(activity_ids)
        return activity_ids

    def _cancel_pipeline_run(self, pipeline_run_id: str) -> list[str]:
        """Stop a pipeline run: store the flag and cancel every active block run.

        Args:
            pipeline_run_id: The pipeline run.

        Returns:
            The activities the runner was asked to cancel.
        """
        activity_ids = self._write(partial(stop_pipeline_run, pipeline_run_id=pipeline_run_id))
        self._cancel_activities(activity_ids)
        return activity_ids

    def _cancel_activities(self, activity_ids: Iterable[str]) -> None:
        """Ask the runner to cancel activities; one that already ended is skipped.

        Args:
            activity_ids: Activities to cancel.
        """
        for activity_id in activity_ids:
            try:
                self._cancel_activity(activity_id)
            except Exception as error:
                LOGGER.info("activity %s was not cancelled: %s", activity_id, error)

    def _reconcile(self) -> list[ReconcileStep]:
        """Carry out reconcile at start, then recompute every running pipeline run.

        Returns:
            The steps carried out.
        """
        with self._session_factory() as session:
            steps = plan_reconcile(session)
        for step in steps:
            self._carry_out(step)
        self._write(recompute_open_pipeline_runs)
        return steps

    def _carry_out(self, step: ReconcileStep) -> None:
        """Carry out one reconcile step.

        Args:
            step: The decision for one unfinished block run.
        """
        activity = step.activity
        if activity is not None:
            activity_id = str(activity["id"])
            if step.action == ReconcileAction.LINK:
                self._write(partial(link_activity, block_run_id=step.block_run_id, activity_id=activity_id))
            status = ActivityStatus(activity["status"])
            if status in ENDED_STATUSES:
                self._on_terminal(activity_id, status, activity)
        elif step.action == ReconcileAction.ORPHAN:
            self._write(partial(fail_block_run, block_run_id=step.block_run_id, error=run_error(ORPHANED)))
        elif step.action == ReconcileAction.RESUBMIT:
            self._resubmit(step.block_run_id)
        elif step.action == ReconcileAction.RELEASE:
            for block_run_id in self._write(partial(release_block_runs, block_run_ids=[step.block_run_id])):
                self._launch(block_run_id)

    def _resubmit(self, block_run_id: str) -> None:
        """Submit again a queued run whose activity was never created, or end it ``orphaned``.

        Args:
            block_run_id: A run in ``queued`` without an activity.
        """
        with self._session_factory() as session:
            state, _blocker = readiness(session, block_run_id)
        if state == Readiness.READY:
            self._launch(block_run_id, fallback_code=ORPHANED)
        else:
            self._write(partial(fail_block_run, block_run_id=block_run_id, error=run_error(ORPHANED)))
