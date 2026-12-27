"""Edit a project's class catalog; class ids are stable and never reused."""

from collections.abc import Sequence
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.models import MAX_COLOR_LENGTH, ClassSpec, ClassView, Clock
from vision_workflow_builder.projects.revision import bump_store_revision
from vision_workflow_builder.projects.service import load_active_project, load_project
from vision_workflow_builder.projects.validation import clean_name
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.ids import new_id
from vision_workflow_builder.storage.project_tables import ProjectClass

PLACEHOLDER_PREFIX = "~"


def active_catalog(session: Session, project_id: str) -> list[tuple[str, str, str | None, int]]:
    """Read what makes up the active catalog of a project: id, name, colour and position of each class.

    Args:
        session: Database session (pending changes are flushed first).
        project_id: Project identifier.

    Returns:
        One tuple per active class in catalog order.
    """
    rows = session.execute(
        select(ProjectClass.id, ProjectClass.name, ProjectClass.color, ProjectClass.position)
        .where(ProjectClass.project_id == project_id, ProjectClass.archived_at.is_(None))
        .order_by(ProjectClass.position, ProjectClass.id)
    )
    return [(row.id, row.name, row.color, row.position) for row in rows]


def to_view(row: ProjectClass) -> ClassView:
    """Build the view of a catalog row.

    Args:
        row: Catalog row.

    Returns:
        The immutable view.
    """
    return ClassView(
        id=row.id,
        project_id=row.project_id,
        name=row.name,
        color=row.color,
        position=row.position,
        archived=row.archived_at is not None,
    )


def validate_specs(specs: Sequence[ClassSpec]) -> list[ClassSpec]:
    """Check a desired catalog and clean its names.

    Args:
        specs: Desired entries, in the wanted order.

    Returns:
        The entries with trimmed names.

    Raises:
        ProjectError: With ``VALIDATION`` for bad names or colors and repeated ids, or
            ``CLASS_NAME_TAKEN`` for two entries with the same name (ignoring case).
    """
    cleaned: list[ClassSpec] = []
    names: set[str] = set()
    ids: set[str] = set()
    for spec in specs:
        name = clean_name(spec.name, "class")
        if spec.color is not None and not 0 < len(spec.color) <= MAX_COLOR_LENGTH:
            raise ProjectError(
                ProjectErrorCode.VALIDATION, "the class color is not valid", {"field": "color"}
            )
        if name.casefold() in names:
            raise ProjectError(
                ProjectErrorCode.CLASS_NAME_TAKEN, f"class {name!r} appears twice", {"name": name}
            )
        if spec.id is not None and spec.id in ids:
            raise ProjectError(
                ProjectErrorCode.VALIDATION, f"class id {spec.id} appears twice", {"class_id": spec.id}
            )
        names.add(name.casefold())
        if spec.id is not None:
            ids.add(spec.id)
        cleaned.append(ClassSpec(name=name, color=spec.color, id=spec.id))
    return cleaned


class ClassCatalog:
    """Business rules of the class catalog; every method takes the session of the caller."""

    def __init__(self, clock: Clock = utc_now) -> None:
        """Create the catalog service.

        Args:
            clock: Source of the current time (replaceable in tests).
        """
        self._clock = clock

    def list_classes(
        self, session: Session, project_id: str, *, include_archived: bool = False
    ) -> list[ClassView]:
        """List the classes of a project in catalog order.

        Args:
            session: Read session.
            project_id: Project identifier.
            include_archived: Whether archived classes are listed too (after the active ones).

        Returns:
            The classes.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND`` when the project does not exist.
        """
        load_project(session, project_id)
        query = select(ProjectClass).where(ProjectClass.project_id == project_id)
        if not include_archived:
            query = query.where(ProjectClass.archived_at.is_(None))
        rows = session.scalars(query.order_by(ProjectClass.position, ProjectClass.id)).all()
        views = [to_view(row) for row in rows]
        return sorted(views, key=lambda view: view.archived)

    def update_classes(
        self, session: Session, project_id: str, specs: Sequence[ClassSpec]
    ) -> list[ClassView]:
        """Replace the active catalog with the desired entries.

        Entries with an id keep that id (rename, recolor, reorder, or restore if archived); entries
        without an id become new classes; active classes missing from ``specs`` are archived, never
        deleted, so labels that reference them stay valid. The store revision grows only when the active
        catalog really changes (a save that sends the same classes bumps nothing).

        Args:
            session: Write session.
            project_id: Project identifier.
            specs: Desired active catalog in the wanted order.

        Returns:
            The active classes in the new order.

        Raises:
            ProjectError: If the project is missing or archived, an id is unknown, or a name is
                invalid or repeated.
        """
        load_active_project(session, project_id)
        wanted = validate_specs(specs)
        existing = {
            row.id: row
            for row in session.scalars(select(ProjectClass).where(ProjectClass.project_id == project_id))
        }
        for spec in wanted:
            if spec.id is not None and spec.id not in existing:
                raise ProjectError(
                    ProjectErrorCode.CLASS_NOT_FOUND, f"class {spec.id} does not exist", {"class_id": spec.id}
                )
        before = active_catalog(session, project_id)
        now = self._clock()
        self._free_names(session, existing, wanted, now)
        result = [
            self._apply(session, project_id, existing, spec, position, now)
            for position, spec in enumerate(wanted)
        ]
        session.flush()
        if active_catalog(session, project_id) != before:
            bump_store_revision(session, project_id)
        return [to_view(row) for row in result]

    @staticmethod
    def _free_names(
        session: Session, existing: dict[str, ProjectClass], wanted: Sequence[ClassSpec], now: datetime
    ) -> None:
        """Archive dropped classes and park renamed ones so no name clashes while applying.

        Args:
            session: Write session.
            existing: Every class of the project by id.
            wanted: Validated desired entries.
            now: Time of the edit (stored as archive time).
        """
        kept = {spec.id for spec in wanted if spec.id is not None}
        renamed = {spec.id for spec in wanted if spec.id in existing and existing[spec.id].name != spec.name}
        for row in existing.values():
            if row.archived_at is None and row.id not in kept:
                row.archived_at = now
            elif row.archived_at is None and row.id in renamed:
                row.name = f"{PLACEHOLDER_PREFIX}{row.id}"
        session.flush()

    def _apply(
        self,
        session: Session,
        project_id: str,
        existing: dict[str, ProjectClass],
        spec: ClassSpec,
        position: int,
        now: datetime,
    ) -> ProjectClass:
        """Create or update one catalog row from its spec.

        Args:
            session: Write session.
            project_id: Project identifier.
            existing: Every class of the project by id.
            spec: Desired entry.
            position: Its position in the new order.
            now: Time of the edit.

        Returns:
            The row.
        """
        if spec.id is None:
            row = ProjectClass(
                id=new_id(),
                project_id=project_id,
                name=spec.name,
                color=spec.color,
                position=position,
                created_at=now,
                updated_at=now,
            )
            session.add(row)
            return row
        row = existing[spec.id]
        row.name = spec.name
        row.color = spec.color
        row.position = position
        row.archived_at = None
        row.updated_at = now
        return row
