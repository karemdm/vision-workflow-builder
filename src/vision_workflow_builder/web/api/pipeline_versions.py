"""Canvas endpoints: save, list and read canvas versions, validate a draft, convert an older project.

The five version routes come from :mod:`vision_workflow_builder.web.api.versioned_documents`
(docs/design/13-slice1-contracts.md §7.1); this module gives the canvas service, which validates every
save against the ports of the registered blocks, and adds ``POST /convert`` (lazy conversion, 13 §6).
"""

from typing import Annotated, Any

from fastapi import Depends, Request
from sqlalchemy.orm import Session

from vision_workflow_builder.blocks._registry import PIPELINE_BLOCKS
from vision_workflow_builder.orchestration.conversion import ConversionPaths, convert_project
from vision_workflow_builder.projects.models import DocumentVersionView
from vision_workflow_builder.projects.pipeline_versions import PipelineVersionService
from vision_workflow_builder.web.api.versioned_documents import (
    VersionedDocumentRoutes,
    versioned_document_router,
)
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_database, get_runtime
from vision_workflow_builder.web.pipeline_schemas import (
    ConvertResponse,
    PipelineIssueResponse,
    PipelineValidateResponse,
)
from vision_workflow_builder.web.runtime import WorkspaceRuntime
from vision_workflow_builder.web.versioned_document_schemas import SaveVersionRequest

VERSIONS = PipelineVersionService(PIPELINE_BLOCKS.port_catalog())
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Runtime = Annotated[WorkspaceRuntime, Depends(get_runtime)]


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


@router.post("/convert")
def convert_pipeline(project_id: str, database: Database, runtime: Runtime) -> ConvertResponse:
    """Turn a project made before the canvas into canvas v1 with adopted runs; idempotent.

    The canvas calls it once when the project has no canvas version. A project that already has one, or
    that has no task, is left without a new version (``converted`` is false). Errors: 404
    ``project_not_found``, 409 ``project_archived``.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        runtime: Started workspace runtime (gives the workspace and activity folders).

    Returns:
        Whether canvas v1 was saved and the latest canvas version number.
    """
    paths = ConversionPaths(runtime.settings.workspace_dir, runtime.activities_dir)
    result = database.write(lambda session: convert_project(session, project_id, VERSIONS, paths))
    return ConvertResponse(converted=result.converted, version_number=result.version_number)
