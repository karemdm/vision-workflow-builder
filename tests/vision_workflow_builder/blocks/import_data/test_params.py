"""Tests for vision_workflow_builder.blocks.import_data.params."""

from typing import Any

import pytest
from pydantic import ValidationError

from vision_workflow_builder.blocks.import_data import params
from vision_workflow_builder.blocks.import_data.params import (
    EveryNthSampling,
    ExistingTaskTarget,
    ImportParams,
    NewTaskTarget,
    TimeSampling,
)
from vision_workflow_builder.tasks import importing, models
from vision_workflow_builder.web import import_schemas


def test_defaults_are_todays_import() -> None:
    """A new Import node: new task named after the folder, jobs of 50, one frame per second, jpg, any use."""
    assert ImportParams().model_dump(mode="json") == {
        "source_path": None,
        "target": {"mode": "new", "name": None},
        "job_size": 50,
        "sampling": {"by": "time", "fps": 1.0},
        "frame_format": "jpg",
        "output": "all_runs",
        "adopted": False,
        "predict_only": False,
    }


def test_limits_match_todays_import_rules() -> None:
    """The block keeps the limits of today's import code (it may not import it: manifests are pure)."""
    assert params.DEFAULT_JOB_SIZE == models.JOB_SIZE
    assert params.MAX_JOB_SIZE == models.MAX_JOB_SIZE
    assert params.MAX_TARGET_FPS == importing.MAX_TARGET_FPS
    assert params.MAX_PATH_LENGTH == import_schemas.MAX_PATH_LENGTH
    assert params.MAX_NAME_LENGTH == import_schemas.MAX_NAME_LENGTH


@pytest.mark.parametrize(
    ("data", "target", "sampling"),
    [
        (
            {"target": {"mode": "existing", "task_id": "t1"}},
            ExistingTaskTarget(mode="existing", task_id="t1"),
            None,
        ),
        ({"target": {"mode": "new", "name": "Street"}}, NewTaskTarget(name="Street"), None),
        ({"sampling": {"by": "every_nth", "n": 5}}, None, EveryNthSampling(by="every_nth", n=5)),
        ({"sampling": {"by": "time", "fps": 2.5}}, None, TimeSampling(fps=2.5)),
    ],
)
def test_target_and_sampling_choose_by_their_tag(
    data: dict[str, Any], target: object | None, sampling: object | None
) -> None:
    """``target.mode`` and ``sampling.by`` pick the variant."""
    read = ImportParams.model_validate(data)
    assert read.target == (target or NewTaskTarget())
    assert read.sampling == (sampling or TimeSampling())


@pytest.mark.parametrize(
    "data",
    [
        {"source_path": ""},
        {"job_size": 0},
        {"job_size": 1001},
        {"sampling": {"by": "time", "fps": 0}},
        {"sampling": {"by": "every_nth", "n": 0}},
        {"target": {"mode": "existing"}},
        {"target": {"mode": "elsewhere"}},
        {"frame_format": "gif"},
        {"output": "first_run"},
        {"upload": True},
    ],
)
def test_bad_params_are_refused(data: dict[str, Any]) -> None:
    """Out-of-range values, unknown variants and unknown fields are refused."""
    with pytest.raises(ValidationError):
        ImportParams.model_validate(data)
