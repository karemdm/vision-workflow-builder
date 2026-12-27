"""Reconcile at start: decide what to do with each block run left unfinished by the last process.

The orchestrator hears about activity ends through ``OrchestratingEventSink``; ends that happened while
the server was down (or before the orchestrator was attached) are found here instead
(docs/design/13-slice1-contracts.md §4). For each block run in ``queued``, ``running`` or
``waiting_deps``:

1. with an ``activity_id``: a terminal status of its activity is applied (``apply``); a live activity
   is left alone (``keep``); an activity row that is gone makes the run an orphan (``orphan``);
2. without one: an activity whose params carry this ``block_run_id`` is linked (``link``), the server
   having stopped between submitting it and storing its id; else a ``queued`` run is submitted again
   (``resubmit``) and becomes an orphan when its inputs no longer resolve, and a ``running`` one is an
   orphan at once;
3. ``waiting_deps`` runs are released when all their upstream runs are done (``release``).

This module only reads and decides; ``Orchestrator.reconcile`` carries the steps out on its own thread.
The submit-again-or-fail rule is adapted from karemdm/continuous-learning (Apache-2.0),
``core/restart.py``: a run that cannot be queued again fails with the code it was refused with, any other
failure gives a fixed code (``orphaned`` here).
"""

from collections.abc import Mapping
from dataclasses import dataclass
from enum import StrEnum
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.models import ActivityStatus, activity_to_dict
from vision_workflow_builder.activities.sql_store import record_to_activity
from vision_workflow_builder.pipeline.launch import BLOCK_RUN_PARAM
from vision_workflow_builder.pipeline.run_states import BlockRunKind, BlockRunState
from vision_workflow_builder.storage.run_tables import BlockRun
from vision_workflow_builder.storage.tables import ActivityRecord

PENDING_STATES = (BlockRunState.QUEUED, BlockRunState.RUNNING, BlockRunState.WAITING_DEPS)
"""Block-run states reconcile looks at; ``waiting_user`` holds no activity and waits for a person."""

ENDED_STATUSES = frozenset(
    {ActivityStatus.DONE, ActivityStatus.FAILED, ActivityStatus.CANCELLED, ActivityStatus.INTERRUPTED}
)
"""Activity statuses that end a block run."""


class ReconcileAction(StrEnum):
    """What reconcile does with one unfinished block run."""

    APPLY = "apply"
    LINK = "link"
    RESUBMIT = "resubmit"
    ORPHAN = "orphan"
    RELEASE = "release"
    KEEP = "keep"


ACTION_ORDER: Mapping[ReconcileAction, int] = {
    ReconcileAction.APPLY: 0,
    ReconcileAction.LINK: 0,
    ReconcileAction.ORPHAN: 1,
    ReconcileAction.RESUBMIT: 2,
    ReconcileAction.RELEASE: 3,
    ReconcileAction.KEEP: 4,
}
"""Missed ends first (they release or stop downstream runs), then new submits, then waiting runs."""


@dataclass(frozen=True)
class ReconcileStep:
    """One decision of reconcile.

    Attributes:
        block_run_id: The unfinished block run.
        action: What to do with it.
        activity: The activity to apply or link, as JSON values; ``None`` for the other actions.
    """

    block_run_id: str
    action: ReconcileAction
    activity: Mapping[str, Any] | None = None


def activity_snapshot(session: Session, activity_id: str) -> dict[str, Any] | None:
    """Read an activity as the JSON values its events carry.

    Args:
        session: Open session.
        activity_id: Activity id.

    Returns:
        ``activity_to_dict`` of the stored activity, or ``None`` when no row holds it.
    """
    record = session.get(ActivityRecord, activity_id)
    return None if record is None else activity_to_dict(record_to_activity(record))


def find_linked_activity(session: Session, project_id: str, block_run_id: str) -> dict[str, Any] | None:
    """Find the activity submitted for a block run whose id was never stored.

    Args:
        session: Open session.
        project_id: Project of the block run (activities are filtered by it first).
        block_run_id: The block run.

    Returns:
        The newest activity of the project whose params carry the block run id, or ``None``.
    """
    records = session.scalars(
        select(ActivityRecord)
        .where(ActivityRecord.project_id == project_id)
        .order_by(ActivityRecord.created_at.desc(), ActivityRecord.id.desc())
    )
    for record in records:
        params = (record.payload or {}).get("params") or {}
        if params.get(BLOCK_RUN_PARAM) == block_run_id:
            return activity_to_dict(record_to_activity(record))
    return None


def pending_block_runs(session: Session) -> list[BlockRun]:
    """List the block runs reconcile looks at, oldest first.

    Args:
        session: Open session.

    Returns:
        Block runs (not action rows) in ``queued``, ``running`` or ``waiting_deps``.
    """
    return list(
        session.scalars(
            select(BlockRun)
            .where(
                BlockRun.kind == BlockRunKind.BLOCK.value,
                BlockRun.state.in_([state.value for state in PENDING_STATES]),
            )
            .order_by(BlockRun.created_at, BlockRun.id)
        )
    )


def decide(session: Session, block_run: BlockRun) -> ReconcileStep:
    """Decide what to do with one unfinished block run.

    Args:
        session: Open session.
        block_run: A block run in ``queued``, ``running`` or ``waiting_deps``.

    Returns:
        The step to carry out.
    """
    if block_run.state == BlockRunState.WAITING_DEPS:
        return ReconcileStep(block_run.id, ReconcileAction.RELEASE)
    if block_run.activity_id is None:
        linked = find_linked_activity(session, block_run.project_id, block_run.id)
        if linked is None:
            queued = block_run.state == BlockRunState.QUEUED
            return ReconcileStep(block_run.id, ReconcileAction.RESUBMIT if queued else ReconcileAction.ORPHAN)
        return ReconcileStep(block_run.id, ReconcileAction.LINK, linked)
    snapshot = activity_snapshot(session, block_run.activity_id)
    if snapshot is None:
        return ReconcileStep(block_run.id, ReconcileAction.ORPHAN)
    if ActivityStatus(snapshot["status"]) in ENDED_STATUSES:
        return ReconcileStep(block_run.id, ReconcileAction.APPLY, snapshot)
    return ReconcileStep(block_run.id, ReconcileAction.KEEP)


def plan_reconcile(session: Session) -> list[ReconcileStep]:
    """Decide what to do with every unfinished block run, in the order the steps must run.

    Args:
        session: Open session.

    Returns:
        One step per unfinished block run: missed ends, orphans, submits, then waiting runs; the age
        order of the runs is kept inside each group.
    """
    steps = [decide(session, block_run) for block_run in pending_block_runs(session)]
    return sorted(steps, key=lambda step: ACTION_ORDER[step.action])
