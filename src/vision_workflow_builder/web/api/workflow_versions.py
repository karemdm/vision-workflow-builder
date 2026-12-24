"""Workflow endpoints: save, list and read versions, and validate a document without saving it.

Handlers are plain functions so FastAPI runs them in worker threads: they wait for database commits.
Domain errors become the ``{code, detail, params}`` envelope through the app's exception handlers.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path, Query, Response

from vision_workflow_builder.projects.models import WorkflowVersionView
from vision_workflow_builder.projects.workflow_validation import WorkflowValidationService
from vision_workflow_builder.projects.workflow_versions import WorkflowVersionService
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_block_registry, get_database
from vision_workflow_builder.web.project_schemas import Paged, page_of
from vision_workflow_builder.web.workflow_schemas import (
    IssueResponse,
    SaveVersionRequest,
    ValidateRequest,
    ValidateResponse,
    WorkflowVersionResponse,
    WorkflowVersionSummary,
)
from vision_workflow_builder.workflow.registry import BlockRegistry

VersionSortKey = Literal["number", "created_at"]
MAX_NUMBER = 2**31 - 1
SortOrder = Literal["asc", "desc"]

router = APIRouter(prefix="/api/v1/projects/{project_id}/workflow", tags=["workflow"])
VERSIONS = WorkflowVersionService()
VALIDATION = WorkflowValidationService()
Database = Annotated[WorkspaceDatabase, Depends(get_database)]
Blocks = Annotated[BlockRegistry, Depends(get_block_registry)]


def version_response(view: WorkflowVersionView) -> WorkflowVersionResponse:
    """Convert a version view that carries its document into a response.

    Args:
        view: The view.

    Returns:
        The response.
    """
    return WorkflowVersionResponse.model_validate(view, from_attributes=True)


@router.post("/versions", status_code=201)
def save_version(
    project_id: str, body: SaveVersionRequest, database: Database, blocks: Blocks, response: Response
) -> WorkflowVersionResponse:
    """Save a workflow document as the next version of an active project.

    Saving a document equal to the latest version adds nothing: that version is returned with 200
    instead of 201. Otherwise the latest version must be ``body.base_number`` (409
    ``workflow_version_conflict``, with ``latest_number`` in the params) and the graph must have no
    issue (422 ``workflow_invalid``, with the issues of ``/validate`` in ``params.issues``).

    Args:
        project_id: Identifier of the project.
        body: The document, the version it started from and an optional note.
        database: Workspace database.
        blocks: Registry of block types and versions.
        response: Response, used to answer 200 when nothing was added.

    Returns:
        The new version, or the unchanged latest one.
    """
    view, created = database.write(
        lambda session: VERSIONS.save(
            session, project_id, body.document, body.note, base_number=body.base_number, registry=blocks
        )
    )
    if not created:
        response.status_code = 200
    return version_response(view)


@router.get("/versions")
def list_versions(
    project_id: str,
    database: Database,
    sort: VersionSortKey = "number",
    order: SortOrder = "desc",
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Paged[WorkflowVersionSummary]:
    """List the versions of a project without their documents, newest first by default.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        sort: Sort key.
        order: ``asc`` or ``desc``.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    page = database.read(
        lambda session: VERSIONS.list_versions(
            session, project_id, sort=sort, descending=order == "desc", limit=limit, cursor=cursor
        )
    )
    return page_of(page, WorkflowVersionSummary)


@router.get("/versions/latest")
def get_latest_version(project_id: str, database: Database) -> WorkflowVersionResponse:
    """Read the newest version of a project with its document.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.

    Returns:
        The version with the highest number.
    """
    return version_response(database.read(lambda session: VERSIONS.latest(session, project_id)))


@router.get("/versions/{number}")
def get_version(
    project_id: str, number: Annotated[int, Path(ge=1, le=MAX_NUMBER)], database: Database
) -> WorkflowVersionResponse:
    """Read one version of a project with its document.

    Args:
        project_id: Identifier of the project.
        number: Version number.
        database: Workspace database.

    Returns:
        The version.
    """
    return version_response(database.read(lambda session: VERSIONS.get(session, project_id, number)))


@router.post("/validate")
def validate_document(
    project_id: str, body: ValidateRequest, database: Database, blocks: Blocks
) -> ValidateResponse:
    """Validate a workflow document against the project's classes and the known block types.

    Nothing is saved, and archived projects are accepted. A document that does not parse as a
    workflow is reported as an issue, not as an HTTP error.

    Args:
        project_id: Identifier of the project.
        body: The document.
        database: Workspace database.
        blocks: Registry of block types and versions.

    Returns:
        Whether the document is valid and every issue found.
    """
    issues = database.read(lambda session: VALIDATION.validate(session, project_id, body.document, blocks))
    return ValidateResponse(valid=not issues, issues=[IssueResponse.from_issue(item) for item in issues])
