"""Tests for vision_workflow_builder.web.schemas."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.web.schemas import ErrorResponse, StrictModel


class Body(StrictModel):
    """Sample request body."""

    name: str


def test_unknown_fields_are_forbidden() -> None:
    """Extra fields make validation fail."""
    assert Body(name="a").name == "a"
    with pytest.raises(ValidationError):
        Body.model_validate({"name": "a", "other": 1})


def test_error_response_defaults() -> None:
    """Params default to empty."""
    assert ErrorResponse(code="x", detail="y").params == {}
