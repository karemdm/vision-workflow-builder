"""Tests for vision_workflow_builder.tasks.transitions."""

from itertools import product

import pytest

from vision_workflow_builder.tasks.errors import TaskError
from vision_workflow_builder.tasks.models import JobAction, JobStage, JobState
from vision_workflow_builder.tasks.transitions import (
    INITIAL_STATUS,
    TRANSITIONS,
    VALID_STATUSES,
    next_status,
)

EXPECTED = {
    ("annotation", "new", "start"): ("annotation", "in_progress"),
    ("annotation", "rejected", "start"): ("annotation", "in_progress"),
    ("annotation", "in_progress", "finish"): ("validation", "new"),
    ("validation", "new", "start"): ("validation", "in_progress"),
    ("validation", "in_progress", "accept"): ("accepted", "completed"),
    ("validation", "in_progress", "reject"): ("annotation", "rejected"),
}


def test_table_is_exactly_the_documented_one() -> None:
    """The table holds the six documented transitions and nothing else."""
    actual = {
        (s.value, t.value, a.value): (ns.value, nt.value) for (s, t, a), (ns, nt) in TRANSITIONS.items()
    }
    assert actual == EXPECTED


def test_table_only_connects_valid_statuses() -> None:
    """Every source and target of the table is a valid status, and the initial one is valid."""
    assert INITIAL_STATUS in VALID_STATUSES
    for (stage, state, _), target in TRANSITIONS.items():
        assert (stage, state) in VALID_STATUSES
        assert target in VALID_STATUSES


def test_every_stage_state_action_combination() -> None:
    """Each of the 12 x 4 combinations either follows the table or raises a coded error."""
    for stage, state, action in product(JobStage, JobState, JobAction):
        expected = EXPECTED.get((stage.value, state.value, action.value))
        if expected is None:
            with pytest.raises(TaskError) as caught:
                next_status(stage, state, action)
            assert caught.value.code == "job_invalid_transition"
            assert caught.value.params == {"stage": stage.value, "state": state.value, "action": action.value}
        else:
            assert tuple(value.value for value in next_status(stage, state, action)) == expected


def test_every_valid_status_is_reachable_from_the_initial_one() -> None:
    """No valid status is a dead island: all can be reached from the start."""
    reached = {INITIAL_STATUS}
    changed = True
    while changed:
        changed = False
        for (stage, state, _), target in TRANSITIONS.items():
            if (stage, state) in reached and target not in reached:
                reached.add(target)
                changed = True
    assert reached == VALID_STATUSES


def test_table_is_read_only() -> None:
    """The table cannot be modified at runtime."""
    with pytest.raises(TypeError):
        TRANSITIONS[(JobStage.ACCEPTED, JobState.COMPLETED, JobAction.START)] = INITIAL_STATUS  # type: ignore[index]
