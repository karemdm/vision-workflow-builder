"""Tests for vision_workflow_builder.web.block_run_file_schemas."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.orchestration.run_file_actions import Dependent, StorageTotals
from vision_workflow_builder.web.block_run_file_schemas import DependentResponse, StorageResponse


def test_responses_mirror_the_service_dataclasses() -> None:
    """Each response is built from its dataclass and carries the same fields."""
    dependent = DependentResponse.model_validate(Dependent("b3", None, "action"), from_attributes=True)
    assert dependent.model_dump() == {"block_run_id": "b3", "block_id": None, "kind": "action"}
    storage = StorageResponse.model_validate(StorageTotals(1, 2, 3, 4), from_attributes=True)
    assert storage.model_dump() == {"bytes_input": 1, "bytes_output": 2, "bytes_tmp": 3, "bytes_items": 4}


def test_responses_refuse_unknown_fields() -> None:
    """The strict base rejects a field the contract does not name."""
    with pytest.raises(ValidationError):
        StorageResponse.model_validate(
            {"bytes_input": 1, "bytes_output": 2, "bytes_tmp": 3, "bytes_items": 4, "x": 1}
        )
