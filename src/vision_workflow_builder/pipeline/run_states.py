"""Run states of pipeline runs and block runs, and the table of allowed block-run transitions.

A *run state* belongs to one stored run; ``never_run``, ``up_to_date`` and ``stale`` are block states
derived from the runs and are not here (docs/design/13-slice1-contracts.md §2.4). The orchestrator
moves a block run only along ``BLOCK_RUN_TRANSITIONS``; a pipeline run's state is recomputed from
its block runs on each change (13 §4). The storage tables mirror these values in CHECK constraints.
"""

from collections.abc import Iterable, Mapping
from enum import StrEnum
from types import MappingProxyType

from vision_workflow_builder.core.errors import AppError

INVALID_TRANSITION = "block_run_invalid_transition"
INTERRUPTED = "interrupted"
"""Error code of a block run whose activity was interrupted (13 §4); Retry starts a new run."""


class RunScope(StrEnum):
    """What a pipeline run covers: one block, a block and its downstream, every stale block, or a pick."""

    BLOCK = "block"
    FROM_HERE = "from"
    ALL = "all"
    SELECTED = "selected"


class BlockRunKind(StrEnum):
    """A block run executes a canvas node; an action records a button inside a block screen (10 §2.12)."""

    BLOCK = "block"
    ACTION = "action"


class PipelineRunState(StrEnum):
    """State of one Run pipeline, Run from here or Run block request."""

    RUNNING = "running"
    DONE = "done"
    PARTLY_FAILED = "partly_failed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class BlockRunState(StrEnum):
    """State of one block run or action row."""

    QUEUED = "queued"
    WAITING_DEPS = "waiting_deps"
    RUNNING = "running"
    WAITING_USER = "waiting_user"
    DONE = "done"
    FAILED = "failed"
    CANCELLED = "cancelled"
    OUTPUT_REMOVED = "output_removed"


ACTIVE_BLOCK_RUN_STATES = frozenset(
    {BlockRunState.QUEUED, BlockRunState.WAITING_DEPS, BlockRunState.RUNNING, BlockRunState.WAITING_USER}
)
"""States of a run that is not finished: a second run of the same block is refused meanwhile."""

SUCCEEDED_BLOCK_RUN_STATES = frozenset({BlockRunState.DONE, BlockRunState.OUTPUT_REMOVED})
"""States of a run that finished well (its output files may have been deleted since)."""

BLOCK_RUN_TRANSITIONS: Mapping[BlockRunState, frozenset[BlockRunState]] = MappingProxyType(
    {
        BlockRunState.QUEUED: frozenset(
            {
                BlockRunState.RUNNING,
                BlockRunState.WAITING_USER,
                # A terminal state missed while the server was down is applied from queued (13 §4).
                BlockRunState.DONE,
                BlockRunState.FAILED,
                BlockRunState.CANCELLED,
            }
        ),
        BlockRunState.WAITING_DEPS: frozenset(
            {BlockRunState.QUEUED, BlockRunState.FAILED, BlockRunState.CANCELLED}
        ),
        BlockRunState.RUNNING: frozenset(
            {BlockRunState.WAITING_USER, BlockRunState.DONE, BlockRunState.FAILED, BlockRunState.CANCELLED}
        ),
        BlockRunState.WAITING_USER: frozenset({BlockRunState.DONE, BlockRunState.CANCELLED}),
        # Delete output files, or Reopen of a human block (10 §5.3, §6.3).
        BlockRunState.DONE: frozenset({BlockRunState.OUTPUT_REMOVED, BlockRunState.WAITING_USER}),
        BlockRunState.FAILED: frozenset(),
        BlockRunState.CANCELLED: frozenset(),
        BlockRunState.OUTPUT_REMOVED: frozenset(),
    }
)
"""Allowed moves of a block run; failed, cancelled and output_removed are final (Retry starts a new run)."""

ACTIVITY_STATUS_RUN_STATES: Mapping[str, tuple[BlockRunState, str | None]] = MappingProxyType(
    {
        "waiting": (BlockRunState.QUEUED, None),
        "running": (BlockRunState.RUNNING, None),
        "done": (BlockRunState.DONE, None),
        "failed": (BlockRunState.FAILED, None),
        "cancelled": (BlockRunState.CANCELLED, None),
        "interrupted": (BlockRunState.FAILED, INTERRUPTED),
    }
)
"""Block-run state, and error code, for each activity status (the values of ``ActivityStatus``)."""


def can_move(current: BlockRunState, target: BlockRunState) -> bool:
    """Tell whether a block run may move from one state to another.

    Args:
        current: State the run is in.
        target: State requested.

    Returns:
        ``True`` when the table allows the move; staying in the same state is not a move.
    """
    return target in BLOCK_RUN_TRANSITIONS[current]


def check_move(current: BlockRunState, target: BlockRunState) -> BlockRunState:
    """Refuse a block-run move the table does not allow.

    Args:
        current: State the run is in.
        target: State requested.

    Returns:
        The target state, for use in an assignment.

    Raises:
        AppError: With code ``block_run_invalid_transition`` and both states as params.
    """
    if not can_move(current, target):
        raise AppError(
            INVALID_TRANSITION,
            {"state": current.value, "target": target.value},
            f"a block run that is {current.value} cannot become {target.value}",
        )
    return target


def state_for_activity(status: str) -> tuple[BlockRunState, str | None]:
    """Map the status of a block run's activity to the block run's state.

    Args:
        status: An ``ActivityStatus`` value.

    Returns:
        The block-run state and the error code to store (``interrupted``), or ``None``.

    Raises:
        ValueError: If the status is unknown.
    """
    try:
        return ACTIVITY_STATUS_RUN_STATES[status]
    except KeyError:
        raise ValueError(f"unknown activity status {status!r}") from None


def pipeline_run_state(block_states: Iterable[BlockRunState], *, stopped: bool = False) -> PipelineRunState:
    """Recompute a pipeline run's state from the states of its block runs (13 §4).

    Args:
        block_states: States of the block runs the run created (skipped plan entries have none).
        stopped: Whether Stop was asked for the whole pipeline run.

    Returns:
        ``running`` while a block run is active; then ``cancelled`` after Stop; ``done`` when every
        block run succeeded; ``partly_failed`` when some failed and others succeeded; ``failed`` when
        some failed and none succeeded; ``cancelled`` when runs were cancelled and none failed.
    """
    states = set(block_states)
    if states & ACTIVE_BLOCK_RUN_STATES:
        return PipelineRunState.RUNNING
    if stopped:
        return PipelineRunState.CANCELLED
    succeeded = bool(states & SUCCEEDED_BLOCK_RUN_STATES)
    if BlockRunState.FAILED in states:
        return PipelineRunState.PARTLY_FAILED if succeeded else PipelineRunState.FAILED
    if BlockRunState.CANCELLED in states:
        return PipelineRunState.CANCELLED
    return PipelineRunState.DONE
