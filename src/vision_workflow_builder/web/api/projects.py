"""Project endpoints: list, create, read, edit, archive, unarchive, the trash steps and the class catalog.

Handlers are plain functions so FastAPI runs them in worker threads: they wait for database commits.
Domain errors become the ``{code, detail, params}`` envelope through the app's exception handlers.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, Response

from vision_workflow_builder.projects.catalog import ClassCatalog
from vision_workflow_builder.projects.listing import MAX_QUERY_LENGTH, ProjectListing, ProjectStateFilter
from vision_workflow_builder.projects.models import ClassSpec
from vision_workflow_builder.projects.service import UNSET, ProjectService
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT
from vision_workflow_builder.web.api.trash import Trash
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_database
from vision_workflow_builder.web.project_schemas import (
    ClassesRequest,
    ClassResponse,
    CreateProjectRequest,
    DeleteImpactResponse,
    Paged,
    ProjectResponse,
    ProjectSummaryResponse,
    RestoreProjectRequest,
    UpdateProjectRequest,
    page_of,
)

SortKey = Literal["name", "created_at", "updated_at"]
SortOrder = Literal["asc", "desc"]

router = APIRouter(prefix="/api/v1/projects", tags=["projects"])
PROJECTS = ProjectService()
LISTING = ProjectListing()
CATALOG = ClassCatalog()
Database = Annotated[WorkspaceDatabase, Depends(get_database)]


@router.get("")
def list_projects(
    database: Database,
    q: Annotated[str | None, Query(max_length=MAX_QUERY_LENGTH)] = None,
    state: ProjectStateFilter | None = None,
    include_archived: bool = False,
    sort: SortKey = "created_at",
    order: SortOrder = "desc",
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Paged[ProjectSummaryResponse]:
    """List projects outside the trash with counts, size and pipeline state, one page at a time.

    Args:
        database: Workspace database.
        q: Words to find in the name, description or id, ignoring case.
        state: ``active``, ``archived`` or ``all``, or a pipeline word (``failed``, ``running``,
            ``waiting_for_you``, ``needs_run``, ``up_to_date``, ``not_run``, ``empty``); left out, archived
            projects follow ``include_archived``.
        include_archived: Whether archived projects are listed when ``state`` is left out.
        sort: Sort key.
        order: ``asc`` or ``desc``.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    if state is None:
        state = ProjectStateFilter.ALL if include_archived else ProjectStateFilter.ACTIVE
    page = database.read(
        lambda session: LISTING.list_summaries(
            session,
            text=q,
            state=state,
            include_archived=include_archived,
            sort=sort,
            descending=order == "desc",
            limit=limit,
            cursor=cursor,
        )
    )
    return page_of(page, ProjectSummaryResponse)


@router.post("", status_code=201)
def create_project(body: CreateProjectRequest, database: Database) -> ProjectResponse:
    """Create a project.

    Args:
        body: Name and optional description of the project.
        database: Workspace database.

    Returns:
        The new project.
    """
    view = database.write(lambda session: PROJECTS.create(session, body.name, body.description))
    return ProjectResponse.model_validate(view, from_attributes=True)


@router.get("/{project_id}")
def get_project(project_id: str, database: Database) -> ProjectResponse:
    """Read one project.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.

    Returns:
        The project.
    """
    view = database.read(lambda session: PROJECTS.get(session, project_id))
    return ProjectResponse.model_validate(view, from_attributes=True)


@router.patch("/{project_id}")
def update_project(project_id: str, body: UpdateProjectRequest, database: Database) -> ProjectResponse:
    """Rename an active project and/or change its description; fields left out stay unchanged.

    Args:
        project_id: Identifier of the project.
        body: New name and/or description.
        database: Workspace database.

    Returns:
        The updated project.
    """
    description = body.description if "description" in body.model_fields_set else UNSET
    view = database.write(
        lambda session: PROJECTS.update(session, project_id, body.name, description=description)
    )
    return ProjectResponse.model_validate(view, from_attributes=True)


@router.post("/{project_id}/archive")
def archive_project(project_id: str, database: Database) -> ProjectResponse:
    """Archive a project (idempotent); its data is kept.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.

    Returns:
        The archived project.
    """
    view = database.write(lambda session: PROJECTS.archive(session, project_id))
    return ProjectResponse.model_validate(view, from_attributes=True)


@router.post("/{project_id}/unarchive")
def unarchive_project(project_id: str, database: Database) -> ProjectResponse:
    """Bring an archived project back (idempotent).

    Args:
        project_id: Identifier of the project.
        database: Workspace database.

    Returns:
        The active project.
    """
    view = database.write(lambda session: PROJECTS.unarchive(session, project_id))
    return ProjectResponse.model_validate(view, from_attributes=True)


@router.get("/{project_id}/delete-impact")
def delete_impact(project_id: str, database: Database, trash: Trash) -> DeleteImpactResponse:
    """Tell what goes with a project moved to the trash, and what a delete for good frees.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        trash: Trash service.

    Returns:
        Counts, size and the activities of the project running now.
    """
    impact = database.read(lambda session: trash.delete_impact(session, project_id))
    return DeleteImpactResponse.model_validate(impact, from_attributes=True)


@router.post("/{project_id}/trash")
def move_to_trash(project_id: str, database: Database, trash: Trash) -> ProjectResponse:
    """Move a project to the trash (idempotent); refused with ``activity_running`` while one of its runs.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        trash: Trash service.

    Returns:
        The project.
    """
    freed = database.read(lambda session: trash.measure(session, project_id))
    view = database.write(lambda session: trash.move_to_trash(session, project_id, freed))
    return ProjectResponse.model_validate(view, from_attributes=True)


@router.post("/{project_id}/restore")
def restore_project(
    project_id: str, database: Database, trash: Trash, body: RestoreProjectRequest | None = None
) -> ProjectResponse:
    """Bring a project back from the trash; a taken name is refused with a free ``suggestion``.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        trash: Trash service.
        body: Optional new name.

    Returns:
        The restored project.
    """
    name = body.name if body is not None else None
    view = database.write(lambda session: trash.restore(session, project_id, name))
    return ProjectResponse.model_validate(view, from_attributes=True)


@router.delete("/{project_id}", status_code=204)
def delete_for_good(project_id: str, database: Database, trash: Trash) -> Response:
    """Delete a project of the trash for good; refused with ``project_not_in_trash`` outside it.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        trash: Trash service.

    Returns:
        An empty 204 response.
    """
    trash.delete_for_good(database, project_id)
    return Response(status_code=204)


@router.get("/{project_id}/classes")
def list_classes(project_id: str, database: Database, include_archived: bool = False) -> list[ClassResponse]:
    """List the classes of a project in catalog order.

    Args:
        project_id: Identifier of the project.
        database: Workspace database.
        include_archived: Whether archived classes are listed too (after the active ones).

    Returns:
        The classes.
    """
    views = database.read(
        lambda session: CATALOG.list_classes(session, project_id, include_archived=include_archived)
    )
    return [ClassResponse.model_validate(view, from_attributes=True) for view in views]


@router.put("/{project_id}/classes")
def update_classes(project_id: str, body: ClassesRequest, database: Database) -> list[ClassResponse]:
    """Replace the active class catalog; classes left out are archived, never deleted.

    Args:
        project_id: Identifier of the project.
        body: Desired catalog in the wanted order.
        database: Workspace database.

    Returns:
        The active classes in the new order.
    """
    specs = [ClassSpec(name=item.name, color=item.color, id=item.id) for item in body.classes]
    views = database.write(lambda session: CATALOG.update_classes(session, project_id, specs))
    return [ClassResponse.model_validate(view, from_attributes=True) for view in views]
