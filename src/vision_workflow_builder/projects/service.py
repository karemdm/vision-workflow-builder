"""Create, rename, archive and list projects."""

from collections.abc import Callable
from dataclasses import replace
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.models import Clock, ProjectView
from vision_workflow_builder.projects.validation import clean_name
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.project_tables import Project

SORT_KEYS = {
    "name": Project.name,
    "created_at": Project.created_at,
    "updated_at": Project.updated_at,
}


def map_page[S, T](page: Page, convert: Callable[[S], T]) -> Page:
    """Convert the rows of a page into views, keeping the paging data.

    Args:
        page: Page of rows.
        convert: Function that builds a view from a row.

    Returns:
        A page with the same cursor and totals and converted items.
    """
    return replace(page, items=[convert(row) for row in page.items])


def to_view(project: Project) -> ProjectView:
    """Build the view of a project row.

    Args:
        project: Project row.

    Returns:
        The immutable view.
    """
    return ProjectView(
        id=project.id,
        name=project.name,
        archived=project.archived_at is not None,
        created_at=project.created_at,
        updated_at=project.updated_at,
    )


def load_project(session: Session, project_id: str) -> Project:
    """Load a project row.

    Args:
        session: Database session.
        project_id: Project identifier.

    Returns:
        The project row.

    Raises:
        ProjectError: With ``PROJECT_NOT_FOUND`` when it does not exist.
    """
    project = session.get(Project, project_id)
    if project is None:
        raise ProjectError(
            ProjectErrorCode.PROJECT_NOT_FOUND,
            f"project {project_id} does not exist",
            {"project_id": project_id},
        )
    return project


def load_active_project(session: Session, project_id: str) -> Project:
    """Load a project that is not archived.

    Args:
        session: Database session.
        project_id: Project identifier.

    Returns:
        The project row.

    Raises:
        ProjectError: With ``PROJECT_NOT_FOUND`` or ``PROJECT_ARCHIVED``.
    """
    project = load_project(session, project_id)
    if project.archived_at is not None:
        raise ProjectError(
            ProjectErrorCode.PROJECT_ARCHIVED,
            f"project {project_id} is archived",
            {"project_id": project_id},
        )
    return project


class ProjectService:
    """Business rules for projects; every method takes the session of the caller.

    Writes must run on the write session of the single writer; the service never commits.
    """

    def __init__(self, clock: Clock = utc_now) -> None:
        """Create the service.

        Args:
            clock: Source of the current time (replaceable in tests).
        """
        self._clock = clock

    def create(self, session: Session, name: str) -> ProjectView:
        """Create a project.

        Args:
            session: Write session.
            name: Name of the project; it must be unique among active projects.

        Returns:
            The new project.

        Raises:
            ProjectError: With ``VALIDATION`` or ``PROJECT_NAME_TAKEN``.
        """
        clean = clean_name(name, "project")
        self._ensure_name_free(session, clean, None)
        now = self._clock()
        project = Project(id=new_id(), name=clean, created_at=now, updated_at=now)
        session.add(project)
        session.flush()
        return to_view(project)

    def rename(self, session: Session, project_id: str, name: str) -> ProjectView:
        """Rename an active project.

        Args:
            session: Write session.
            project_id: Project identifier.
            name: New name.

        Returns:
            The updated project.

        Raises:
            ProjectError: If the project is missing or archived, or the name is invalid or taken.
        """
        project = load_active_project(session, project_id)
        clean = clean_name(name, "project")
        self._ensure_name_free(session, clean, project_id)
        project.name = clean
        project.updated_at = self._clock()
        session.flush()
        return to_view(project)

    def archive(self, session: Session, project_id: str) -> ProjectView:
        """Archive a project (idempotent); its data is kept.

        Args:
            session: Write session.
            project_id: Project identifier.

        Returns:
            The archived project.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND`` when it does not exist.
        """
        project = load_project(session, project_id)
        if project.archived_at is None:
            now = self._clock()
            project.archived_at = now
            project.updated_at = now
            session.flush()
        return to_view(project)

    def unarchive(self, session: Session, project_id: str) -> ProjectView:
        """Bring an archived project back (idempotent).

        Args:
            session: Write session.
            project_id: Project identifier.

        Returns:
            The active project.

        Raises:
            ProjectError: If it does not exist or an active project took its name meanwhile.
        """
        project = load_project(session, project_id)
        if project.archived_at is not None:
            self._ensure_name_free(session, project.name, project_id)
            project.archived_at = None
            project.updated_at = self._clock()
            session.flush()
        return to_view(project)

    def get(self, session: Session, project_id: str) -> ProjectView:
        """Read a project.

        Args:
            session: Read session.
            project_id: Project identifier.

        Returns:
            The project.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND`` when it does not exist.
        """
        return to_view(load_project(session, project_id))

    def list_projects(
        self,
        session: Session,
        *,
        include_archived: bool = False,
        sort: str = "created_at",
        descending: bool = False,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
    ) -> Page:
        """List projects with cursor pagination.

        Args:
            session: Read session.
            include_archived: Whether archived projects are listed too.
            sort: One of ``name``, ``created_at`` and ``updated_at``.
            descending: Whether to sort in descending order.
            limit: Page size.
            cursor: Cursor of the previous page.

        Returns:
            A page of ``ProjectView`` items.
        """
        query = select(Project)
        if not include_archived:
            query = query.where(Project.archived_at.is_(None))
        page = paginate(
            session,
            query,
            id_column=Project.id,
            sortable=SORT_KEYS,
            sort=sort,
            descending=descending,
            limit=limit,
            cursor=cursor,
        )
        return map_page(page, to_view)

    @staticmethod
    def _ensure_name_free(session: Session, name: str, own_id: str | None) -> None:
        """Refuse a name already used by another active project, ignoring case (as class names do).

        Args:
            session: Database session.
            name: Candidate name.
            own_id: Project that may keep the name, if any.

        Raises:
            ProjectError: With ``PROJECT_NAME_TAKEN``.
        """
        query: Any = select(Project.id, Project.name).where(Project.archived_at.is_(None))
        if own_id is not None:
            query = query.where(Project.id != own_id)
        wanted = name.casefold()
        if any(other.casefold() == wanted for _, other in session.execute(query)):
            raise ProjectError(
                ProjectErrorCode.PROJECT_NAME_TAKEN,
                f"a project named {name!r} already exists",
                {"name": name},
            )
