"""Live run events on the SSE stream: ``block_run.updated``, ``pipeline_run.updated`` and ``pipeline.saved``.

Contract: docs/design/13-slice1-contracts.md §7.3. ``RunEventRecorder`` listens to the sessions of the
workspace database. Every flush that inserts a block run or changes its state, inserts a pipeline run or
changes its state, or inserts a canvas version records one event; the events are published once the
transaction commits and dropped when it rolls back. So every writer (the run endpoint, the orchestrator,
lazy conversion, the canvas save) publishes without calling anything, and a client never hears of a
change that was not stored.

Decision (B8b, working decision, open to review): the progress of a running block run comes from its
activity. The orchestrator turns each ``activity.started`` and ``activity.progress`` event of a block
run's activity into a ``block_run.updated`` with state ``running`` (``running_update``), derived as the
state reads derive it (B8a). The broker coalesces ``block_run.updated`` to two per second per
``block_run_id`` (``web/broker.py``).
"""

import logging
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from sqlalchemy import event, inspect
from sqlalchemy.orm import Session, sessionmaker

from vision_workflow_builder.activities.runner import EventSink
from vision_workflow_builder.orchestration.state import LIVE_STATES
from vision_workflow_builder.pipeline.run_states import BlockRunKind, BlockRunState
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion
from vision_workflow_builder.storage.run_tables import BlockRun, PipelineRun

LOGGER = logging.getLogger(__name__)
BLOCK_RUN_UPDATED = "block_run.updated"
PIPELINE_RUN_UPDATED = "pipeline_run.updated"
PIPELINE_SAVED = "pipeline.saved"
PENDING_INFO_KEY = "vwb_run_events"
"""Key of ``Session.info`` that holds the events recorded in the open transaction."""
SESSION_EVENTS = ("after_flush", "after_commit", "after_rollback")


@dataclass(frozen=True)
class RunEvent:
    """One live event waiting for its transaction to commit.

    Attributes:
        type: Event type.
        data: JSON payload.
    """

    type: str
    data: dict[str, Any]


def block_run_payload(
    row: BlockRun, state: str | None = None, progress: float | None = None, message: str | None = None
) -> dict[str, Any]:
    """Describe a block run for ``block_run.updated``.

    Args:
        row: The block run.
        state: The state it shows; its stored state by default.
        progress: Share done (0 to 1) of a running run.
        message: Status text; the English message of its error by default.

    Returns:
        ``{project_id, block_id, block_run_id, pipeline_run_id, state, progress, eta_seconds, message}``;
        ``eta_seconds`` is null in slice 1.
    """
    error = row.error if isinstance(row.error, Mapping) else {}
    text = message if message is not None else error.get("message")
    return {
        "project_id": row.project_id,
        "block_id": row.block_id,
        "block_run_id": row.id,
        "pipeline_run_id": row.pipeline_run_id,
        "state": state or row.state,
        "progress": progress,
        "eta_seconds": None,
        "message": str(text) if text else None,
    }


def running_update(row: BlockRun, activity: Mapping[str, Any]) -> dict[str, Any] | None:
    """Describe a block run whose activity started or progressed.

    Args:
        row: The block run of the activity.
        activity: The event data: the activity (``activity.started``) or ``{progress, message, queue}``.

    Returns:
        The ``block_run.updated`` payload with state ``running``, the activity's progress and message, or
        ``None`` when the run is no longer ``queued`` or ``running`` (it ended meanwhile).
    """
    if BlockRunState(row.state) not in LIVE_STATES:
        return None
    progress = activity.get("progress")
    message = activity.get("message")
    return block_run_payload(
        row,
        BlockRunState.RUNNING.value,
        float(progress) if isinstance(progress, int | float) else None,
        str(message) if message else "",
    )


def state_changed(row: object) -> bool:
    """Tell whether a pending row's ``state`` column changed in this flush.

    Args:
        row: A block run or pipeline run held by the session.

    Returns:
        ``True`` when its state history has changes.
    """
    state = inspect(row)
    return state is not None and bool(state.attrs.state.history.has_changes())


def row_event(row: object, is_new: bool) -> tuple[tuple[str, str], RunEvent] | None:
    """Give the live event of one row a flush wrote.

    Args:
        row: A row of the flush.
        is_new: Whether the flush inserts it.

    Returns:
        The key that keeps one event per row and the event, or ``None`` for a row that publishes nothing
        (an action row, a change other than the state, another table).
    """
    if isinstance(row, BlockRun) and row.kind == BlockRunKind.BLOCK.value and (is_new or state_changed(row)):
        return (BLOCK_RUN_UPDATED, row.id), RunEvent(BLOCK_RUN_UPDATED, block_run_payload(row))
    if isinstance(row, PipelineRun) and (is_new or state_changed(row)):
        data = {"project_id": row.project_id, "pipeline_run_id": row.id, "state": row.state}
        return (PIPELINE_RUN_UPDATED, row.id), RunEvent(PIPELINE_RUN_UPDATED, data)
    if isinstance(row, PipelineVersion) and is_new:
        saved: dict[str, Any] = {"project_id": row.project_id, "number": row.number}
        return (PIPELINE_SAVED, row.id), RunEvent(PIPELINE_SAVED, saved)
    return None


class RunEventRecorder:
    """Records run and canvas changes on flush and publishes them on commit."""

    def __init__(self, sink: EventSink) -> None:
        """Keep the sink.

        Args:
            sink: Where the events go (the broker, through the terminal-state hook).
        """
        self._sink = sink

    def install(self, factory: sessionmaker[Session]) -> None:
        """Listen to the sessions a factory opens.

        Args:
            factory: The workspace session factory (the writer's sessions come from it).
        """
        for name in SESSION_EVENTS:
            event.listen(factory, name, getattr(self, name))

    def uninstall(self, factory: sessionmaker[Session]) -> None:
        """Stop listening to a factory's sessions.

        Args:
            factory: The factory given to ``install``.
        """
        for name in SESSION_EVENTS:
            event.remove(factory, name, getattr(self, name))

    def after_flush(self, session: Session, flush_context: object) -> None:
        """Record the events of the rows a flush wrote (the session still shows its pre-flush state).

        Args:
            session: The flushing session.
            flush_context: Unused flush details.
        """
        pending: dict[tuple[str, str], RunEvent] = session.info.setdefault(PENDING_INFO_KEY, {})
        new = set(session.new)
        for row in [*session.new, *session.dirty]:
            found = row_event(row, row in new)
            if found is not None:
                pending[found[0]] = found[1]

    def after_commit(self, session: Session) -> None:
        """Publish the events of the committed transaction, oldest first.

        Args:
            session: The committed session.
        """
        pending: dict[tuple[str, str], RunEvent] = session.info.pop(PENDING_INFO_KEY, {})
        for recorded in pending.values():
            try:
                self._sink.publish(recorded.type, recorded.data)
            except Exception:
                LOGGER.exception("publishing %s failed", recorded.type)

    def after_rollback(self, session: Session) -> None:
        """Drop the events of a transaction that rolled back.

        Args:
            session: The session.
        """
        session.info.pop(PENDING_INFO_KEY, None)
