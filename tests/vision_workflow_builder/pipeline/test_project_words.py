"""Tests for vision_workflow_builder.pipeline.project_words."""

import pytest

from vision_workflow_builder.pipeline.project_words import PipelineWord, pipeline_word


@pytest.mark.parametrize(
    ("states", "word", "running"),
    [
        ([], PipelineWord.EMPTY, 0),
        (["never_run", "never_run"], PipelineWord.NOT_RUN, 0),
        (["up_to_date", "done"], PipelineWord.UP_TO_DATE, 0),
        (["up_to_date", "never_run"], PipelineWord.NEEDS_RUN, 0),
        (["stale"], PipelineWord.NEEDS_RUN, 0),
        (["cancelled", "up_to_date"], PipelineWord.NEEDS_RUN, 0),
        (["output_removed"], PipelineWord.NEEDS_RUN, 0),
        (["waiting_user", "stale"], PipelineWord.WAITING_FOR_YOU, 0),
        (["running", "queued", "waiting_deps", "stale"], PipelineWord.RUNNING, 3),
        (["failed", "running"], PipelineWord.FAILED, 1),
    ],
)
def test_pipeline_word_follows_the_precedence_of_home(
    states: list[str], word: PipelineWord, running: int
) -> None:
    """Failed beats running, then waiting, then needs a run, up to date and not run yet."""
    assert pipeline_word(states) == (word, running)
