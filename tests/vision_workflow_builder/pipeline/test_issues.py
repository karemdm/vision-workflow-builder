"""Tests for vision_workflow_builder.pipeline.issues."""

import json
from pathlib import Path

import pytest

from vision_workflow_builder.pipeline.issues import PipelineDocumentError, PipelineIssue, PipelineIssueCode

LOCALES = Path(__file__).parents[3] / "frontend" / "src" / "i18n" / "locales"


def test_issue_json_names_the_code_and_every_location() -> None:
    """The API form carries the code as text and every location field, unset ones as null."""
    issue = PipelineIssue(
        PipelineIssueCode.PORT_SINGLE_LINK, "takes one link", node_id="p", edge_id="e2", port="items"
    )
    assert issue.to_json() == {
        "code": "port_single_link",
        "message": "takes one link",
        "node_id": "p",
        "edge_id": "e2",
        "port": "items",
        "field": None,
    }


@pytest.mark.parametrize(
    ("code", "text"),
    [
        (PipelineIssueCode.CYCLE, "pipeline_cycle"),
        (PipelineIssueCode.PORT_KIND_MISMATCH, "port_kind_mismatch"),
        (PipelineIssueCode.PORT_SINGLE_LINK, "port_single_link"),
    ],
)
def test_contract_codes_keep_their_text(code: PipelineIssueCode, text: str) -> None:
    """The three codes of the slice 1 contract are spelled as the contract writes them."""
    assert code == text


def test_document_error_keeps_every_issue_and_names_the_first() -> None:
    """The error holds all issues; its text starts with the first issue's code."""
    issues = [
        PipelineIssue(PipelineIssueCode.INVALID_DOCUMENT, "bad nodes", field="nodes"),
        PipelineIssue(PipelineIssueCode.INVALID_DOCUMENT, "bad edges", field="edges"),
    ]
    error = PipelineDocumentError(issues)
    assert error.issues == tuple(issues)
    assert str(error) == "pipeline_invalid_document: bad nodes"


def test_document_error_needs_an_issue() -> None:
    """An empty issue list is a programming error."""
    with pytest.raises(ValueError, match="at least one issue"):
        PipelineDocumentError([])


@pytest.mark.parametrize("language", ["en", "pt"])
def test_every_code_has_a_canvas_message(language: str) -> None:
    """The canvas has a message for each code, in English and Portuguese, and none for unknown codes."""
    messages = json.loads((LOCALES / f"{language}.json").read_text(encoding="utf-8"))["canvas"]["issues"]
    assert set(messages) == {str(code) for code in PipelineIssueCode}
