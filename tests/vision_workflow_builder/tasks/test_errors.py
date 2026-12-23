"""Tests for vision_workflow_builder.tasks.errors."""

from vision_workflow_builder.core.errors import status_for
from vision_workflow_builder.tasks.errors import TaskError, TaskErrorCode


def test_error_carries_code_params_and_detail() -> None:
    """The error exposes the string code, params and detail."""
    error = TaskError(TaskErrorCode.JOB_NOT_FOUND, "missing", {"job_id": "j"})
    assert (error.code, error.detail, error.params) == ("job_not_found", "missing", {"job_id": "j"})


def test_every_code_maps_to_a_non_default_status() -> None:
    """Each code has an explicit HTTP status in the central table."""
    assert all(status_for(code.value) != 500 for code in TaskErrorCode)
