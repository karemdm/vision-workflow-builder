"""Create, edit, archive and list projects."""

from collections.abc import Callable
from dataclasses import replace
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.models import Clock, ProjectView
from vision_workflow_builder.projects.validation import clean_description, clean_name
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.project_tables import Project


class Unset:
    """Type of ``UNSET``: a field the caller left out, as opposed to one set to ``None``."""


UNSET = Unset()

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
        description=project.description,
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
    """Load a project that is neither in the trash nor archived.

    Args:
        session: Database session.
        project_id: Project identifier.

    Returns:
        The project row.

    Raises:
        ProjectError: With ``PROJECT_NOT_FOUND`` (``in_trash`` set for a project in the trash) or
            ``PROJECT_ARCHIVED``.
    """
    project = load_project(session, project_id)
    if project.deleted_at is not None:
        raise ProjectError(
            ProjectErrorCode.PROJECT_NOT_FOUND,
            f"project {project_id} is in the trash",
            {"project_id": project_id, "in_trash": True},
        )
    if project.archived_at is not None:
        raise ProjectError(
            ProjectErrorCode.PROJECT_ARCHIVED,
            f"project {project_id} is archived",
            {"project_id": project_id},
        )
    return project


def taken_names(session: Session, own_id: str | None = None) -> set[str]:
    """Collect the names that active projects outside the trash hold, ignoring case.

    Args:
        session: Database session.
        own_id: Project whose own name is left out, if any.

    Returns:
        The names, case-folded.
    """
    query: Any = select(Project.name).where(Project.archived_at.is_(None), Project.deleted_at.is_(None))
    if own_id is not None:
        query = query.where(Project.id != own_id)
    return {name.casefold() for name in session.scalars(query)}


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

    def create(self, session: Session, name: str, description: str | None = None) -> ProjectView:
        """Create a project.

        Args:
            session: Write session.
            name: Name of the project; it must be unique among active projects.
            description: Optional description; blank means none.

        Returns:
            The new project.

        Raises:
            ProjectError: With ``VALIDATION`` or ``PROJECT_NAME_TAKEN``.
        """
        clean = clean_name(name, "project")
        text = clean_description(description)
        self._ensure_name_free(session, clean, None)
        now = self._clock()
        project = Project(id=new_id(), name=clean, description=text, created_at=now, updated_at=now)
        session.add(project)
        session.flush()
        return to_view(project)

    def update(
        self,
        session: Session,
        project_id: str,
        name: str | None = None,
        *,
        description: str | Unset | None = UNSET,
    ) -> ProjectView:
        """Rename an active project and/or change its description; what is left out stays as it is.

        Args:
            session: Write session.
            project_id: Project identifier.
            name: New name, or ``None`` to keep it.
            description: New description (blank or ``None`` clears it), or ``UNSET`` to keep it.

        Returns:
            The updated project.

        Raises:
            ProjectError: If the project is missing or archived, or a value is invalid or the name taken.
        """
        project = load_active_project(session, project_id)
        if name is not None:
            clean = clean_name(name, "project")
            self._ensure_name_free(session, clean, project_id)
            project.name = clean
        if not isinstance(description, Unset):
            project.description = clean_description(description)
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
        query = select(Project).where(Project.deleted_at.is_(None))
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
        """Refuse a name used by another active, not trashed project, ignoring case (as class names do).

        Args:
            session: Database session.
            name: Candidate name.
            own_id: Project that may keep the name, if any.

        Raises:
            ProjectError: With ``PROJECT_NAME_TAKEN``.
        """
        if name.casefold() in taken_names(session, own_id):
            raise ProjectError(
                ProjectErrorCode.PROJECT_NAME_TAKEN,
                f"a project named {name!r} already exists",
                {"name": name},
            )
