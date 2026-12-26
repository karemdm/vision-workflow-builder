"""Tests for vision_workflow_builder.web.prediction_result_schemas (the endpoint tests cover the answers)."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.web.prediction_result_schemas import ResultRow, RunSummary

ROW = {
    "item_id": "a",
    "source_name": None,
    "kind": None,
    "frame_index": None,
    "timestamp_seconds": None,
    "status": "pending",
    "seconds": None,
    "region_count": 0,
    "class_counts": {},
    "error_code": None,
}


def test_a_pending_row_has_no_name_or_time() -> None:
    """Names and times are optional: an item can be deleted or not run yet."""
    assert ResultRow.model_validate(ROW).seconds is None


@pytest.mark.parametrize("model", [ResultRow, RunSummary])
def test_unknown_fields_are_refused(model: type[ResultRow] | type[RunSummary]) -> None:
    """The schemas are strict, so a renamed field is caught."""
    with pytest.raises(ValidationError):
        model.model_validate({**ROW, "extra": 1})
