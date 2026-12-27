"""Canvas endpoints: save, list and read canvas versions, and validate a draft without saving it.

The five routes come from :mod:`vision_workflow_builder.web.api.versioned_documents`
(docs/design/13-slice1-contracts.md §7.1); this module gives the canvas service, which validates every
save against the ports of the registered blocks.
"""

from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS
from vision_workflow_builder.projects.models import DocumentVersionView
from vision_workflow_builder.projects.pipeline_versions import PipelineVersionService
from vision_workflow_builder.web.api.versioned_documents import (
    VersionedDocumentRoutes,
    versioned_document_router,
)
from vision_workflow_builder.web.pipeline_schemas import PipelineIssueResponse, PipelineValidateResponse
from vision_workflow_builder.web.versioned_document_schemas import SaveVersionRequest

VERSIONS = PipelineVersionService(PIPELINE_BLOCKS.port_catalog())


def save_pipeline(
    session: Session, project_id: str, body: SaveVersionRequest, request: Request
) -> tuple[DocumentVersionView, bool]:
    """Save a canvas version whose document reads and whose graph has no issue.

    Args:
        session: Write session.
        project_id: Identifier of the project.
        body: The document, the version it started from and an optional note.
        request: Current request (unused: the block catalogue is fixed).

    Returns:
        The version and whether it was created.
    """
    return VERSIONS.save(session, project_id, body.document, body.note, base_number=body.base_number)


def validate_pipeline_draft(
    session: Session, project_id: str, document: dict[str, Any], request: Request
) -> PipelineValidateResponse:
    """Validate a canvas draft against the registered blocks.

    Args:
        session: Read session.
        project_id: Identifier of the project.
        document: The pipeline JSON document.
        request: Current request (unused: the block catalogue is fixed).

    Returns:
        Whether the document is valid and every issue found.
    """
    issues = VERSIONS.validate(session, project_id, document)
    return PipelineValidateResponse(
        valid=not issues, issues=[PipelineIssueResponse.from_issue(issue) for issue in issues]
    )


router = versioned_document_router(
    "/api/v1/projects/{project_id}/pipeline",
    "pipeline",
    VersionedDocumentRoutes(VERSIONS, save_pipeline, validate_pipeline_draft),
    PipelineValidateResponse,
)
