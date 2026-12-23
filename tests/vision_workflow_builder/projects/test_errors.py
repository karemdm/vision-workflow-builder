"""Tests for vision_workflow_builder.projects.errors."""

from vision_workflow_builder.core.errors import status_for
from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode


def test_error_carries_code_params_and_detail() -> None:
    """The error exposes the string code, params and detail."""
    error = ProjectError(ProjectErrorCode.PROJECT_NOT_FOUND, "missing", {"project_id": "p"})
    assert (error.code, error.detail, error.params) == ("project_not_found", "missing", {"project_id": "p"})


def test_every_code_maps_to_a_non_default_status() -> None:
    """Each code has an explicit HTTP status in the central table."""
    assert all(status_for(code.value) != 500 for code in ProjectErrorCode)
