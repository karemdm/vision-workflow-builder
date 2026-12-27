"""Project endpoints: list, create, read, edit, archive, unarchive and the class catalog.

Handlers are plain functions so FastAPI runs them in worker threads: they wait for database commits.
Domain errors become the ``{code, detail, params}`` envelope through the app's exception handlers.
"""

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query

from vision_workflow_builder.projects.catalog import ClassCatalog
from vision_workflow_builder.projects.models import ClassSpec
from vision_workflow_builder.projects.service import UNSET, ProjectService
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, MAX_LIMIT
from vision_workflow_builder.web.database import WorkspaceDatabase
from vision_workflow_builder.web.dependencies import get_database
from vision_workflow_builder.web.project_schemas import (
    ClassesRequest,
    ClassResponse,
    CreateProjectRequest,
    Paged,
    ProjectResponse,
    UpdateProjectRequest,
    page_of,
)

SortKey = Literal["name", "created_at", "updated_at"]
SortOrder = Literal["asc", "desc"]

router = APIRouter(prefix="/api/v1/projects", tags=["projects"])
PROJECTS = ProjectService()
CATALOG = ClassCatalog()
Database = Annotated[WorkspaceDatabase, Depends(get_database)]


@router.get("")
def list_projects(
    database: Database,
    include_archived: bool = False,
    sort: SortKey = "created_at",
    order: SortOrder = "desc",
    limit: Annotated[int, Query(ge=1, le=MAX_LIMIT)] = DEFAULT_LIMIT,
    cursor: str | None = None,
) -> Paged[ProjectResponse]:
    """List projects with cursor pagination.

    Args:
        database: Workspace database.
        include_archived: Whether archived projects are listed too.
        sort: Sort key.
        order: ``asc`` or ``desc``.
        limit: Page size.
        cursor: Cursor from the previous page.

    Returns:
        The page.
    """
    page = database.read(
        lambda session: PROJECTS.list_projects(
            session,
            include_archived=include_archived,
            sort=sort,
            descending=order == "desc",
            limit=limit,
            cursor=cursor,
        )
    )
    return page_of(page, ProjectResponse)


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
