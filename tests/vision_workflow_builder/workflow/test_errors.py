"""Tests for vision_workflow_builder.workflow.errors."""

import pytest

from vision_workflow_builder.workflow.errors import (
    ValidationIssue,
    WorkflowError,
    WorkflowErrorCode,
    WorkflowValidationError,
)


def test_workflow_error_keeps_code_message_and_ids() -> None:
    """The code, message and ids are available and the code prefixes the text."""
    error = WorkflowError(WorkflowErrorCode.CYCLE, "loop", node_id="a", edge_id="e1")
    assert (error.code, error.message, error.node_id, error.edge_id) == (
        WorkflowErrorCode.CYCLE,
        "loop",
        "a",
        "e1",
    )
    assert str(error) == "workflow_cycle: loop"


def test_validation_error_summarises_issues() -> None:
    """The first issue gives the code and ids; the count of the others is in the message."""
    issues = [
        ValidationIssue(WorkflowErrorCode.UNKNOWN_BLOCK, "first", node_id="n1"),
        ValidationIssue(WorkflowErrorCode.CYCLE, "second", edge_id="e2"),
    ]
    error = WorkflowValidationError(issues)
    assert error.code is WorkflowErrorCode.UNKNOWN_BLOCK
    assert error.node_id == "n1"
    assert error.message == "first (and 1 more)"
    assert error.issues == tuple(issues)
    assert WorkflowValidationError(issues[1:]).message == "second"


def test_validation_error_needs_an_issue() -> None:
    """An empty issue list is a programming error."""
    with pytest.raises(ValueError, match="at least one issue"):
        WorkflowValidationError([])


@pytest.mark.parametrize(
    ("issue", "expected"),
    [
        (ValidationIssue(WorkflowErrorCode.CYCLE, "x"), {}),
        (ValidationIssue(WorkflowErrorCode.INVALID_PARAMS, "x", param="a.b"), {"param": "a.b"}),
        (
            ValidationIssue(WorkflowErrorCode.BLOCK_RULE, "x", param="p", rule="r"),
            {"param": "p", "rule": "r"},
        ),
    ],
)
def test_issue_params_hold_only_what_is_set(issue: ValidationIssue, expected: dict[str, str]) -> None:
    """``params`` lists the parameter path and rule key when present, else stays empty."""
    assert issue.params == expected
