"""Request and response schemas shared by the workflow and canvas version endpoints."""

from datetime import datetime
from typing import Annotated, Any

from pydantic import Field

from vision_workflow_builder.projects.models import MAX_NOTE_LENGTH
from vision_workflow_builder.web.schemas import StrictModel

NOTE_CAP = MAX_NOTE_LENGTH * 10
MAX_NUMBER = 2**31 - 1


class SaveVersionRequest(StrictModel):
    """Body that saves a document version.

    Attributes:
        document: The JSON document (the service reads, checks and canonicalises it).
        note: Optional free-text note (the service trims it and enforces its length).
        base_number: Number of the version the draft started from; ``null`` or absent when the
            project has no version yet. A newer latest version answers 409 with the kind's conflict
            code (``workflow_version_conflict``, ``pipeline_version_conflict``).
    """

    document: dict[str, Any]
    note: Annotated[str, Field(max_length=NOTE_CAP)] | None = None
    base_number: Annotated[int, Field(ge=1, le=MAX_NUMBER)] | None = None


class VersionSummary(StrictModel):
    """A saved document version without its document, as listed.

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


class VersionResponse(VersionSummary):
    """A saved document version with its document.

    Attributes:
        document: The canonical document, in the current schema version.
    """

    document: dict[str, Any]


class ValidateRequest(StrictModel):
    """Body that asks to validate a document without saving it.

    Attributes:
        document: The JSON document.
    """

    document: dict[str, Any]
