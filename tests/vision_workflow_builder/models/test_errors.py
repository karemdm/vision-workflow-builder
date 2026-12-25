"""Tests for vision_workflow_builder.models.errors."""

from vision_workflow_builder.core.errors import status_for
from vision_workflow_builder.models.errors import ModelError, ModelErrorCode


def test_error_carries_code_params_and_detail() -> None:
    """The error exposes the string code, params and detail."""
    error = ModelError(ModelErrorCode.MODEL_NOT_FOUND, "missing", {"model_id": "m"})
    assert (error.code, error.detail, error.params) == ("model_not_found", "missing", {"model_id": "m"})


def test_every_code_maps_to_a_client_error_status() -> None:
    """Each code has an explicit 4xx status in the central table."""
    assert all(400 <= status_for(code.value) < 500 for code in ModelErrorCode)
