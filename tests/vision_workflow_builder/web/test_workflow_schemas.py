"""Tests of the request schema of the workflow version endpoints."""

import pytest
from pydantic import ValidationError

from vision_workflow_builder.web.workflow_schemas import (
    NOTE_CAP,
    IssueResponse,
    SampleTestRequest,
    SaveVersionRequest,
)
from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowErrorCode


def test_request_needs_a_document_object_and_caps_the_note() -> None:
    """The document must be an object, the note is optional and capped, unknown fields are refused."""
    assert SaveVersionRequest(document={"a": 1}).note is None
    for bad in ({"document": []}, {"document": {}, "note": "n" * (NOTE_CAP + 1)}, {"document": {}, "x": 1}):
        with pytest.raises(ValidationError):
            SaveVersionRequest(**bad)


def test_issue_response_carries_param_and_rule() -> None:
    """The engine issue's parameter path and rule key reach ``params``; absent ones stay empty."""
    plain = IssueResponse.from_issue(ValidationIssue(WorkflowErrorCode.CYCLE, "loop"))
    assert plain.params == {}
    ruled = IssueResponse.from_issue(
        ValidationIssue(WorkflowErrorCode.BLOCK_RULE, "bad", param="min_width", rule="min_le_max")
    )
    assert ruled.params == {"param": "min_width", "rule": "min_le_max"}


@pytest.mark.parametrize(
    "bad",
    [{"document": {}}, {"document": {}, "item_id": ""}, {"document": {}, "item_id": "i", "base_number": 0}],
)
def test_sample_test_request_needs_an_item_and_a_valid_base(bad: dict[str, object]) -> None:
    """A test names one item; the base version, when given, is a positive number."""
    with pytest.raises(ValidationError):
        SampleTestRequest(**bad)  # type: ignore[arg-type]
