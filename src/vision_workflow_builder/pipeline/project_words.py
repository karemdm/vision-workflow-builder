"""The pipeline state word of a whole project, as Home shows it (docs/design/screens/home.md §5.2).

Pure: it collapses the block states ``orchestration.state.pipeline_state`` computes into one word and the
number of blocks that are queued, waiting for their inputs or running. ``orchestration.project_states``
caches the result per project so the Home list reads it with one query.
"""

from collections.abc import Iterable
from enum import StrEnum

from vision_workflow_builder.pipeline.run_states import BlockRunState
from vision_workflow_builder.pipeline.staleness import DerivedBlockState

RUNNING_STATES = frozenset(
    {BlockRunState.QUEUED.value, BlockRunState.WAITING_DEPS.value, BlockRunState.RUNNING.value}
)
UP_TO_DATE_STATES = frozenset({DerivedBlockState.UP_TO_DATE.value, BlockRunState.DONE.value})


class PipelineWord(StrEnum):
    """The pipeline state of a whole project (home.md §5.2); the order is the order of precedence."""

    FAILED = "failed"
    RUNNING = "running"
    WAITING_FOR_YOU = "waiting_for_you"
    NEEDS_RUN = "needs_run"
    UP_TO_DATE = "up_to_date"
    NOT_RUN = "not_run"
    EMPTY = "empty"


def pipeline_word(states: Iterable[str]) -> tuple[PipelineWord, int]:
    """Collapse the states of a project's blocks into the word Home shows.

    Args:
        states: Block states of the latest canvas (``orchestration.state.BlockStateView.state``).

    Returns:
        The word and the number of blocks that are queued, waiting or running.
    """
    values = list(states)
    running = sum(state in RUNNING_STATES for state in values)
    if not values:
        return PipelineWord.EMPTY, 0
    if BlockRunState.FAILED.value in values:
        return PipelineWord.FAILED, running
    if running:
        return PipelineWord.RUNNING, running
    if BlockRunState.WAITING_USER.value in values:
        return PipelineWord.WAITING_FOR_YOU, 0
    if all(state == DerivedBlockState.NEVER_RUN.value for state in values):
        return PipelineWord.NOT_RUN, 0
    if all(state in UP_TO_DATE_STATES for state in values):
        return PipelineWord.UP_TO_DATE, 0
    return PipelineWord.NEEDS_RUN, 0
