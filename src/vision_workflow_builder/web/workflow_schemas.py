"""Request and response schemas of the workflow version endpoints."""

from datetime import datetime
from typing import Annotated, Any

from pydantic import Field

from vision_workflow_builder.projects.models import MAX_NOTE_LENGTH
from vision_workflow_builder.web.schemas import StrictModel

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
