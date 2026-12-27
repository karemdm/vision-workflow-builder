"""Tests for vision_workflow_builder.pipeline.run_states."""

from itertools import product

import pytest

from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.core.errors import AppError, status_for
from vision_workflow_builder.pipeline.run_states import (
    BlockRunState,
    PipelineRunState,
    can_move,
    check_move,
    pipeline_run_state,
    state_for_activity,
)

S = BlockRunState
P = PipelineRunState

ALLOWED = {
    (S.QUEUED, S.RUNNING),
    (S.QUEUED, S.WAITING_USER),
    (S.QUEUED, S.DONE),
    (S.QUEUED, S.FAILED),
    (S.QUEUED, S.CANCELLED),
    (S.WAITING_DEPS, S.QUEUED),
    (S.WAITING_DEPS, S.FAILED),
    (S.WAITING_DEPS, S.CANCELLED),
    (S.RUNNING, S.WAITING_USER),
    (S.RUNNING, S.DONE),
    (S.RUNNING, S.FAILED),
    (S.RUNNING, S.CANCELLED),
    (S.WAITING_USER, S.DONE),
    (S.WAITING_USER, S.CANCELLED),
    (S.DONE, S.OUTPUT_REMOVED),
    (S.DONE, S.WAITING_USER),
}


@pytest.mark.parametrize(("current", "target"), list(product(S, S)))
def test_transition_truth_table(current: S, target: S) -> None:
    """Every pair of states is allowed exactly when the truth table lists it; staying is no move."""
    assert can_move(current, target) is ((current, target) in ALLOWED)


def test_check_move_returns_the_target_or_refuses_with_409() -> None:
    """An allowed move gives the target back; a refused one names both states."""
    assert check_move(S.RUNNING, S.DONE) is S.DONE
    with pytest.raises(AppError) as caught:
        check_move(S.FAILED, S.RUNNING)
    assert (caught.value.code, caught.value.params) == (
        "block_run_invalid_transition",
        {"state": "failed", "target": "running"},
    )
    assert status_for(caught.value.code) == 409


@pytest.mark.parametrize(
    ("status", "expected"),
    [
        (ActivityStatus.WAITING, (S.QUEUED, None)),
        (ActivityStatus.RUNNING, (S.RUNNING, None)),
        (ActivityStatus.DONE, (S.DONE, None)),
        (ActivityStatus.FAILED, (S.FAILED, None)),
        (ActivityStatus.CANCELLED, (S.CANCELLED, None)),
        (ActivityStatus.INTERRUPTED, (S.FAILED, "interrupted")),
    ],
)
def test_every_activity_status_maps_to_a_run_state(
    status: ActivityStatus, expected: tuple[S, str | None]
) -> None:
    """Each activity status has a block-run state; an interrupted activity fails its run."""
    assert state_for_activity(status.value) == expected


def test_unknown_activity_status_is_refused() -> None:
    """A status outside ActivityStatus is a programming error."""
    with pytest.raises(ValueError, match="paused"):
        state_for_activity("paused")


@pytest.mark.parametrize(
    ("states", "stopped", "expected"),
    [
        ([S.DONE, S.QUEUED], False, P.RUNNING),
        ([S.DONE, S.WAITING_USER], True, P.RUNNING),
        ([S.DONE, S.CANCELLED], True, P.CANCELLED),
        ([], False, P.DONE),
        ([S.DONE, S.OUTPUT_REMOVED], False, P.DONE),
        ([S.DONE, S.FAILED, S.CANCELLED], False, P.PARTLY_FAILED),
        ([S.FAILED, S.CANCELLED], False, P.FAILED),
        ([S.DONE, S.CANCELLED], False, P.CANCELLED),
    ],
)
def test_pipeline_run_state_is_recomputed_from_block_runs(
    states: list[S], stopped: bool, expected: P
) -> None:
    """Running while a block run is active, then cancelled, done, partly failed or failed."""
    assert pipeline_run_state(states, stopped=stopped) is expected
