"""Request and response schemas of the workflow version endpoints."""

from datetime import datetime
from typing import Annotated, Any

from pydantic import Field

from vision_workflow_builder.projects.models import MAX_NOTE_LENGTH
from vision_workflow_builder.web.schemas import StrictModel
from vision_workflow_builder.workflow.errors import ValidationIssue

NOTE_CAP = MAX_NOTE_LENGTH * 10


class SaveVersionRequest(StrictModel):
    """Body that saves a workflow version.

    Attributes:
        document: The workflow JSON document (the engine checks and migrates it).
        note: Optional free-text note (the service trims it and enforces its length).
    """

    document: dict[str, Any]
    note: Annotated[str, Field(max_length=NOTE_CAP)] | None = None


class WorkflowVersionSummary(StrictModel):
    """A saved workflow version without its document, as listed.

    Attributes:
        id: Unique identifier.
        project_id: Owning project.
        number: Version number, 1 for the first and increasing per project.
        content_hash: SHA-256 of the canonical document.
        note: Free-text note, if any.
        created_at: Time the version was saved (UTC).
    """

    id: str
    project_id: str
    number: int
    content_hash: str
    note: str | None
    created_at: datetime


class WorkflowVersionResponse(WorkflowVersionSummary):
    """A saved workflow version with its document.

    Attributes:
        document: The canonical workflow document, in the current schema version.
    """

    document: dict[str, Any]


class ValidateRequest(StrictModel):
    """Body that asks to validate a workflow document without saving it.

    Attributes:
        document: The workflow JSON document.
    """

    document: dict[str, Any]


class IssueResponse(StrictModel):
    """One problem found in a workflow document.

    Attributes:
        code: Engine error code, e.g. ``workflow_cycle`` or ``workflow_required_input_missing``.
        message: Plain English explanation.
        node_id: Node the problem is about, if any.
        edge_id: Edge the problem is about, if any.
        port: Port the problem is about, if any.
        params: Values for a translated message (empty when the engine gives none).
    """

    code: str
    message: str
    node_id: str | None = None
    edge_id: str | None = None
    port: str | None = None
    params: dict[str, Any] = Field(default_factory=dict)

    @classmethod
    def from_issue(cls, issue: ValidationIssue) -> "IssueResponse":
        """Convert an engine issue.

        Args:
            issue: The issue.

        Returns:
            The response item.
        """
        return cls(
            code=issue.code.value,
            message=issue.message,
            node_id=issue.node_id,
            edge_id=issue.edge_id,
            port=issue.port,
        )


class ValidateResponse(StrictModel):
    """Result of validating a document.

    Attributes:
        valid: Whether no issue was found.
        issues: Every issue found.
    """

    valid: bool
    issues: list[IssueResponse]
