"""Tests for vision_workflow_builder.web.pipeline_run_schemas."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.orchestration.planning import RunRequest
from vision_workflow_builder.pipeline.run_states import RunScope
from vision_workflow_builder.web.pipeline_run_schemas import RunPipelineRequest


def test_body_converts_to_the_planner_request() -> None:
    """Lists become tuples; omitted fields take their defaults; unknown fields and version 0 are refused."""
    body = RunPipelineRequest.model_validate(
        {"version_number": 3, "scope": "selected", "block_ids": ["a", "b"], "skip_block_ids": ["b"]}
    )
    assert body.dry_run is False
    assert body.to_request() == RunRequest(3, RunScope.SELECTED, None, ("a", "b"), ("b",))
    for bad in ({"version_number": 0, "scope": "all"}, {"version_number": 1, "scope": "all", "x": 1}):
        with pytest.raises(ValidationError):
            RunPipelineRequest.model_validate(bad)
