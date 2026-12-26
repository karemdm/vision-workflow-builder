"""Tests for vision_workflow_builder.web.prediction_schemas."""

from typing import Any

import pytest
from pydantic import ValidationError

from vision_workflow_builder.web.prediction_schemas import PredictionScope


@pytest.mark.parametrize(
    "fields",
    [
        {"kind": "task", "task_id": "t"},
        {"kind": "job", "job_id": "j"},
        {"kind": "items", "item_ids": ["a"]},
    ],
)
def test_scope_accepts_the_field_of_its_kind(fields: dict[str, Any]) -> None:
    """Each kind needs exactly its own field."""
    assert PredictionScope(**fields).kind == fields["kind"]


@pytest.mark.parametrize(
    "fields",
    [
        {"kind": "task"},
        {"kind": "job", "task_id": "t"},
        {"kind": "items"},
        {"kind": "task", "task_id": "t", "item_ids": ["a"]},
        {"kind": "items", "item_ids": ["a"] * 10_001},
    ],
)
def test_scope_refuses_missing_extra_or_too_many_fields(fields: dict[str, Any]) -> None:
    """A missing field, a field of another kind or more than 10,000 ids is refused."""
    with pytest.raises(ValidationError):
        PredictionScope(**fields)
