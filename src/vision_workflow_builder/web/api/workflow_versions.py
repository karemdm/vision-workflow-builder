"""Workflow endpoints: save, list and read versions, and validate a document without saving it.

The five routes come from :mod:`vision_workflow_builder.web.api.versioned_documents`; this module
gives the workflow service, saving checked against the application's block registry, and validation
against the project's classes and the known block types.
"""

from typing import Any

from fastapi import Request
from sqlalchemy.orm import Session

from vision_workflow_builder.projects.models import DocumentVersionView
from vision_workflow_builder.projects.workflow_validation import WorkflowValidationService
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.web.api.versioned_documents import (
    VersionedDocumentRoutes,
    versioned_document_router,
)
from vision_workflow_builder.web.dependencies import get_block_registry
from vision_workflow_builder.web.versioned_document_schemas import SaveVersionRequest
from vision_workflow_builder.web.workflow_schemas import IssueResponse, ValidateResponse

VERSIONS = WorkflowVersionService()
VALIDATION = WorkflowValidationService()


def save_workflow(
    session: Session, project_id: str, body: SaveVersionRequest, request: Request
) -> tuple[DocumentVersionView, bool]:
    """Save a workflow version whose graph has no issue for the application's block registry.

    Args:
        session: Write session.
        project_id: Identifier of the project.
        body: The document, the version it started from and an optional note.
        request: Current request (gives the block registry).

    Returns:
        The version and whether it was created.
    """
    registry = get_block_registry(request)
    return VERSIONS.save(
        session, project_id, body.document, body.note, base_number=body.base_number, registry=registry
    )


def validate_workflow(
    session: Session, project_id: str, document: dict[str, Any], request: Request
) -> ValidateResponse:
    """Validate a workflow document against the project's classes and the known block types.

    Args:
        session: Read session.
        project_id: Identifier of the project.
        document: The workflow JSON document.
        request: Current request (gives the block registry).

    Returns:
        Whether the document is valid and every issue found.
    """
    issues = VALIDATION.validate(session, project_id, document, get_block_registry(request))
    return ValidateResponse(valid=not issues, issues=[IssueResponse.from_issue(item) for item in issues])


router = versioned_document_router(
    "/api/v1/projects/{project_id}/workflow",
    "workflow",
    VersionedDocumentRoutes(VERSIONS, save_workflow, validate_workflow),
    ValidateResponse,
)
