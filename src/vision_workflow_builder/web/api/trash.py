"""Trash endpoints: list the projects in the trash, sum it up, empty it (13-slice1-contracts.md §7.1).

The per-project trash endpoints (delete impact, Move to trash, restore, delete for good) live with the
other project routes in ``web/api/projects.py`` and share ``get_trash`` from here.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response

from vision_workflow_builder.projects.trash import TrashPlaces, TrashService
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import (
    get_activities_dir,
    get_blob_store,
    get_database,
    get_settings,
)
from vision_workflow_builder.web.project_schemas import (
    Paged,
    TrashedProjectResponse,
    TrashSummaryResponse,
    page_of,
)

router = APIRouter(prefix="/api/v1/trash", tags=["trash"])
Database = Annotated[WorkspaceDatabase, Depends(get_database)]


def get_trash(request: Request) -> TrashService:
    """Build the trash service on the workspace folders of the running app.

    Args:
        request: Current request.

    Returns:
        The service.

    Raises:
        AppError: With ``service_unavailable`` when the app runs without a workspace.
    """
    places = TrashPlaces(
        workspace=get_settings(request).workspace_dir,
        activities_dir=get_activities_dir(request),
        blobs=get_blob_store(request),
    )
    return TrashService(places)


Trash = Annotated[TrashService, Depends(get_trash)]


@router.get("")
def list_trash(
    database: Database,
    trash: Trash,
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Paged[TrashedProjectResponse]:
    """List the projects in the trash, the last moved first, with their sizes.

    Args:
        database: Workspace database.
        trash: Trash service.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    page = database.read(lambda session: trash.list_trash(session, limit=limit, cursor=cursor))
    return page_of(page, TrashedProjectResponse)


@router.get("/summary")
def trash_summary(database: Database, trash: Trash) -> TrashSummaryResponse:
    """Count the projects in the trash and add up what emptying it frees, with one aggregate read.

    Args:
        database: Workspace database.
        trash: Trash service.

    Returns:
        The count and the bytes.
    """
    summary = database.read(trash.summary)
    return TrashSummaryResponse.model_validate(summary, from_attributes=True)


@router.post("/empty", status_code=204)
def empty_trash(database: Database, trash: Trash) -> Response:
    """Delete every project of the trash for good; refused with ``activity_running`` while one runs.

    Args:
        database: Workspace database.
        trash: Trash service.

    Returns:
        An empty 204 response.
    """
    trash.empty(database)
    return Response(status_code=204)
