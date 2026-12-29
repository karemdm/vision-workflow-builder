"""The project trash: delete impact, Move to trash, list, restore, delete for good and empty.

Moving a project to the trash only sets ``deleted_at``: the project leaves the list, frees its name and
keeps everything, so it can be restored. It is refused with ``activity_running`` while an activity or a
block run of the project is active; the trash never cancels for the user. Restoring checks the name
again and, on a clash, refuses with ``project_name_taken`` carrying a free ``suggestion`` ("Name (2)").

Deleting for good (one project, or every project when the trash is emptied) is a purge in a crash-safe
order (docs/design/13-slice1-contracts.md §3): write the marker ``projects/<pid>/.purging``, delete the
folders (the run files and the activity folders, the marker stays) and the blobs no other project nor
model references, delete the rows (activity records, events, then the project row, whose children
follow by cascade), and remove the marker with the project folder last. A restart finishes every marked
purge (``finish_marked_purges``) before the runner starts. A purge waits until no activity of the
workspace is queued or running, since an import stores a blob before its rows list it.

The size a delete for good frees is measured once, when the project is moved to the trash, and cached in
``project_states.trash_bytes`` (scale audit 2026-12-29, issue 355): the trash list and its summary read
the cache, so they no longer walk folders per row. A project in the trash cannot run anything, so its
own files do not change; the cache is cleared on restore. A project trashed before the cache existed is
measured after start (``fill_missing_trash_bytes``) and, until then, on the spot.

The purge order, the idle rule and the free-name suggestion are adapted from karemdm/continuous-learning
(Apache-2.0), ``ml/core/purge.py``, ``ml/core/project_trash.py`` and ``archive/importer.py``.
"""

import logging
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass, replace
from datetime import datetime
from pathlib import Path
from typing import Any, Protocol, cast

from sqlalchemy import Select, delete, func, select
from sqlalchemy.orm import Session

from vision_workflow_builder.activities.models import ActivityStatus
from vision_workflow_builder.orchestration.run_files import (
    PURGE_MARKER,
    finish_purge,
    folder_bytes,
    folder_name,
    mark_purge,
    marked_purges,
    project_dir,
    remove_project_files,
)
from vision_workflow_builder.pipeline.run_states import ACTIVE_BLOCK_RUN_STATES, BlockRunKind
from vision_workflow_builder.projects.errors import ProjectError, ProjectErrorCode
from vision_workflow_builder.projects.models import MAX_NAME_LENGTH, Clock, ProjectView
from vision_workflow_builder.projects.service import load_project, taken_names, to_view
from vision_workflow_builder.projects.validation import clean_name
from vision_workflow_builder.storage.base import utc_now
from vision_workflow_builder.storage.blobs import BlobStore
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.project_cache import project_state_row
from vision_workflow_builder.storage.project_tables import Item, Project, ProjectState, Task, Video
from vision_workflow_builder.storage.run_tables import BlockRun
from vision_workflow_builder.storage.tables import ActivityRecord, Event

LOGGER = logging.getLogger(__name__)
ACTIVE_ACTIVITY_STATUSES = (ActivityStatus.WAITING.value, ActivityStatus.RUNNING.value)
ACTIVE_RUN_STATES = tuple(state.value for state in ACTIVE_BLOCK_RUN_STATES)
HASH_CHUNK = 500
"""Hashes per ``IN`` query, well under SQLite's limit of bound parameters."""
TRASH_SORT = {"deleted_at": Project.deleted_at}


class Database(Protocol):
    """Runs reads on their own session and writes on the single writer (``web.database``)."""

    def read[T](self, function: Callable[[Session], T]) -> T:
        """Run a read-only callable on a fresh session.

        Args:
            function: Callable that receives the read session.

        Returns:
            The callable's result.
        """
        ...

    def write[T](self, function: Callable[[Session], T]) -> T:
        """Run a callable on the single writer and wait for its commit.

        Args:
            function: Callable that receives the write session; it must not commit.

        Returns:
            The callable's result.
        """
        ...


@dataclass(frozen=True)
class TrashPlaces:
    """Where a project keeps files outside the database.

    Attributes:
        workspace: Workspace folder (run files under ``projects/<pid>``).
        activities_dir: Parent folder of the activity folders.
        blobs: Content-addressed store of the item files.
    """

    workspace: Path
    activities_dir: Path
    blobs: BlobStore


@dataclass(frozen=True)
class DeleteImpact:
    """What goes with a project when it is moved to the trash and later deleted for good.

    Attributes:
        tasks: Number of tasks.
        items: Number of images and frames.
        runs: Number of block runs (action rows left out).
        bytes: Bytes a delete for good frees: run files, activity folders and blobs only it uses.
        active_activities: Activities of the project that are queued or running now.
    """

    tasks: int
    items: int
    runs: int
    bytes: int
    active_activities: int


@dataclass(frozen=True)
class TrashedProjectView:
    """A project in the trash.

    Attributes:
        id: Project id.
        name: Its name.
        description: Its description, if any.
        archived: Whether it was archived before it was moved to the trash.
        deleted_at: When it was moved to the trash (UTC).
        bytes: Bytes a delete for good frees.
    """

    id: str
    name: str
    description: str | None
    archived: bool
    deleted_at: datetime
    bytes: int


@dataclass(frozen=True)
class TrashSummary:
    """The whole trash at a glance (``GET /trash/summary``).

    Attributes:
        projects: Number of projects in the trash.
        bytes: Bytes emptying the trash frees (the cached size of each project).
    """

    projects: int
    bytes: int


@dataclass(frozen=True)
class PurgePlan:
    """What a purge deletes outside the database, read before anything is deleted.

    Attributes:
        activity_ids: Activities of the project; their folders go.
        blob_hashes: Blobs only this project references; they go.
    """

    activity_ids: list[str]
    blob_hashes: list[str]


def chunks(values: list[str]) -> Iterator[list[str]]:
    """Split a list into slices small enough for one ``IN`` query.

    Args:
        values: The values.

    Yields:
        Consecutive slices of at most ``HASH_CHUNK`` values.
    """
    for start in range(0, len(values), HASH_CHUNK):
        yield values[start : start + HASH_CHUNK]


def own_blob_sizes(session: Session, project_id: str) -> dict[str, int]:
    """Give the size of every blob a project's items and videos reference.

    Args:
        session: Database session.
        project_id: Project id.

    Returns:
        Blob hash to size in bytes.
    """
    sizes: dict[str, int] = {}
    for table in (Item, Video):
        query = (
            select(table.blob_hash, table.size_bytes)
            .join(Task, table.task_id == Task.id)
            .where(Task.project_id == project_id)
        )
        sizes.update({digest: int(value) for digest, value in session.execute(query)})
    return sizes


def shared_blobs(session: Session, project_id: str, hashes: list[str]) -> set[str]:
    """Find which of a project's blobs another project's items or videos, or a model, reference.

    Args:
        session: Database session.
        project_id: Project id.
        hashes: Blob hashes the project references.

    Returns:
        The hashes that must stay.
    """
    shared: set[str] = set()
    for part in chunks(hashes):
        for table in (Item, Video):
            query = (
                select(table.blob_hash)
                .join(Task, table.task_id == Task.id)
                .where(Task.project_id != project_id, table.blob_hash.in_(part))
            )
            shared.update(session.scalars(query))
        shared.update(session.scalars(select(ModelRecord.version).where(ModelRecord.version.in_(part))))
    return shared


def exclusive_blob_sizes(session: Session, project_id: str) -> dict[str, int]:
    """Give the blobs only this project references, with their sizes.

    Args:
        session: Database session.
        project_id: Project id.

    Returns:
        Blob hash to size in bytes, for blobs a purge of the project deletes.
    """
    sizes = own_blob_sizes(session, project_id)
    for digest in shared_blobs(session, project_id, sorted(sizes)):
        del sizes[digest]
    return sizes


def activity_ids(session: Session, project_id: str) -> list[str]:
    """List the activities of a project, whatever their state.

    Args:
        session: Database session.
        project_id: Project id.

    Returns:
        Activity ids, sorted.
    """
    query = (
        select(ActivityRecord.id).where(ActivityRecord.project_id == project_id).order_by(ActivityRecord.id)
    )
    return list(session.scalars(query))


def activity_folders(places: TrashPlaces, ids: Iterable[str]) -> list[Path]:
    """Give the folders of activities.

    Args:
        places: Where the files are.
        ids: Activity ids.

    Returns:
        ``<activities_dir>/<id>`` for each id.
    """
    return [places.activities_dir / folder_name(activity_id) for activity_id in ids]


def count_rows(session: Session, query: Select[Any]) -> int:
    """Count the rows of a ``select(func.count())`` query.

    Args:
        session: Database session.
        query: The counting query.

    Returns:
        The count, 0 when there is none.
    """
    return int(session.scalar(query) or 0)


def active_activity_count(session: Session, project_id: str | None) -> int:
    """Count the queued or running activities of a project, or of the whole workspace.

    Args:
        session: Database session.
        project_id: Project id, or ``None`` for every activity.

    Returns:
        The number of activities that are not finished.
    """
    query = (
        select(func.count())
        .select_from(ActivityRecord)
        .where(ActivityRecord.status.in_(ACTIVE_ACTIVITY_STATUSES))
    )
    if project_id is not None:
        query = query.where(ActivityRecord.project_id == project_id)
    return count_rows(session, query)


def active_run_count(session: Session, project_id: str) -> int:
    """Count the block runs of a project that are not finished.

    Args:
        session: Database session.
        project_id: Project id.

    Returns:
        The number of queued, waiting or running block runs.
    """
    query = (
        select(func.count())
        .select_from(BlockRun)
        .where(BlockRun.project_id == project_id, BlockRun.state.in_(ACTIVE_RUN_STATES))
    )
    return count_rows(session, query)


def project_bytes(session: Session, places: TrashPlaces, project_id: str) -> int:
    """Measure what a delete for good of a project frees.

    Args:
        session: Database session.
        places: Where the files are.
        project_id: Project id.

    Returns:
        Bytes of its run files, its activity folders and the blobs only it references.
    """
    files = folder_bytes(project_dir(places.workspace, project_id))
    activities = sum(
        folder_bytes(path) for path in activity_folders(places, activity_ids(session, project_id))
    )
    return files + activities + sum(exclusive_blob_sizes(session, project_id).values())


def cached_trash_bytes(session: Session, project_ids: list[str] | None = None) -> dict[str, int]:
    """Read the cached sizes of projects in the trash.

    Args:
        session: Database session.
        project_ids: Only these projects; every project in the trash when ``None``.

    Returns:
        Project id to its cached size; projects without a cached size are missing.
    """
    query = (
        select(ProjectState.project_id, ProjectState.trash_bytes)
        .join(Project, Project.id == ProjectState.project_id)
        .where(Project.deleted_at.is_not(None), ProjectState.trash_bytes.is_not(None))
    )
    if project_ids is not None:
        query = query.where(ProjectState.project_id.in_(project_ids))
    return {project_id: int(value) for project_id, value in session.execute(query)}


def unmeasured_trash_ids(session: Session) -> list[str]:
    """List the projects in the trash without a cached size.

    Args:
        session: Database session.

    Returns:
        Project ids, sorted.
    """
    measured = select(ProjectState.project_id).where(ProjectState.trash_bytes.is_not(None))
    query = select(Project.id).where(Project.deleted_at.is_not(None), Project.id.not_in(measured))
    return list(session.scalars(query.order_by(Project.id)))


def store_trash_bytes(session: Session, sizes: dict[str, int]) -> int:
    """Cache measured sizes of projects that are still in the trash and still unmeasured.

    Args:
        session: Write session.
        sizes: Project id to the bytes measured on a read session.

    Returns:
        The number of sizes stored.
    """
    stored = 0
    for project_id, value in sizes.items():
        project = session.get(Project, project_id)
        if project is None or project.deleted_at is None:
            continue
        row = project_state_row(session, project_id)
        if row.trash_bytes is None:
            row.trash_bytes = value
            stored += 1
    return stored


def fill_missing_trash_bytes(database: Database, places: TrashPlaces) -> int:
    """Measure the projects trashed before the size cache existed (run after start).

    Args:
        database: Workspace database.
        places: Where the files are.

    Returns:
        The number of sizes stored.
    """
    ids = database.read(unmeasured_trash_ids)
    sizes = database.read(
        lambda session: {project_id: project_bytes(session, places, project_id) for project_id in ids}
    )
    return database.write(lambda session: store_trash_bytes(session, sizes)) if sizes else 0


def free_name(taken: set[str], wanted: str) -> str:
    """Choose a name no active project holds: ``<name> (2)``, ``(3)``, and so on.

    Args:
        taken: Names in use, case-folded.
        wanted: The name that is taken.

    Returns:
        The first free numbered name, at most ``MAX_NAME_LENGTH`` characters.
    """
    number = 1
    while True:
        number += 1
        suffix = f" ({number})"
        name = wanted[: MAX_NAME_LENGTH - len(suffix)].rstrip() + suffix
        if name.casefold() not in taken:
            return name


def load_trashed(session: Session, project_id: str) -> Project:
    """Load a project that is in the trash.

    Args:
        session: Database session.
        project_id: Project id.

    Returns:
        The project row.

    Raises:
        ProjectError: With ``PROJECT_NOT_FOUND`` or ``PROJECT_NOT_IN_TRASH``.
    """
    project = load_project(session, project_id)
    if project.deleted_at is None:
        raise ProjectError(
            ProjectErrorCode.PROJECT_NOT_IN_TRASH,
            f"project {project_id} is not in the trash",
            {"project_id": project_id},
        )
    return project


def ensure_workspace_idle(session: Session) -> None:
    """Refuse a purge while any activity of the workspace is queued or running.

    Args:
        session: Database session.

    Raises:
        ProjectError: With ``ACTIVITY_RUNNING`` and the number of active activities.
    """
    count = active_activity_count(session, None)
    if count:
        raise ProjectError(
            ProjectErrorCode.ACTIVITY_RUNNING,
            "an activity is running; delete for good once it ends",
            {"count": count},
        )


def check_purgeable(session: Session, project_id: str) -> None:
    """Check that a project may be deleted for good now.

    Args:
        session: Database session.
        project_id: Project id.

    Raises:
        ProjectError: With ``PROJECT_NOT_FOUND``, ``PROJECT_NOT_IN_TRASH`` or ``ACTIVITY_RUNNING``.
    """
    load_trashed(session, project_id)
    ensure_workspace_idle(session)


def purge_plan(session: Session, project_id: str) -> PurgePlan:
    """Read what a purge deletes outside the database, before deleting anything.

    Args:
        session: Database session.
        project_id: Project id.

    Returns:
        Its activity ids and the blobs only it references.
    """
    return PurgePlan(activity_ids(session, project_id), sorted(exclusive_blob_sizes(session, project_id)))


def delete_project_rows(session: Session, project_id: str) -> None:
    """Delete a project's events, activity records and project row; its other rows follow by cascade.

    Args:
        session: Write session.
        project_id: Project id; a project already gone is ignored.
    """
    session.execute(delete(Event).where(Event.project_id == project_id))
    session.execute(delete(ActivityRecord).where(ActivityRecord.project_id == project_id))
    session.execute(delete(Project).where(Project.id == project_id))


def purge_project(database: Database, places: TrashPlaces, project_id: str, *, resume: bool = False) -> None:
    """Delete a project for good in the crash-safe order of 13 §3.

    Args:
        database: Workspace database.
        places: Where the files are.
        project_id: Project id.
        resume: Whether this finishes a marked purge at start (no trash or idle check: the purge was
            accepted before, and no activity runs yet).

    Raises:
        ProjectError: When the project is missing or not in the trash, or an activity runs.
        OSError: If another program keeps a file open; the marker stays and the next start finishes.
    """
    if not resume:
        database.read(lambda session: check_purgeable(session, project_id))
    mark_purge(places.workspace, project_id)
    plan = database.read(lambda session: purge_plan(session, project_id))
    remove_project_files(places.workspace, project_id, activity_folders(places, plan.activity_ids))
    for digest in plan.blob_hashes:
        places.blobs.delete(digest)
    database.write(lambda session: delete_project_rows(session, project_id))
    finish_purge(places.workspace, project_id)


def finish_marked_purges(database: Database, places: TrashPlaces) -> list[str]:
    """Finish every purge a crash or a held file interrupted; called at start, before the runner starts.

    Args:
        database: Workspace database.
        places: Where the files are.

    Returns:
        The projects whose purge was finished; one that still fails is logged and kept marked.
    """
    finished: list[str] = []
    for project_id in marked_purges(places.workspace):
        try:
            purge_project(database, places, project_id, resume=True)
        except OSError:
            LOGGER.warning("the purge of project %s could not be finished yet", project_id, exc_info=True)
            continue
        finished.append(project_id)
    return finished


class TrashService:
    """The project trash; reads and writes go through the caller's ``Database``."""

    def __init__(self, places: TrashPlaces, clock: Clock = utc_now) -> None:
        """Create the service.

        Args:
            places: Where projects keep files outside the database.
            clock: Source of the current time (replaceable in tests).
        """
        self._places = places
        self._clock = clock

    def delete_impact(self, session: Session, project_id: str) -> DeleteImpact:
        """Tell what goes with a project, for the Move to trash dialog and the trash confirm.

        Args:
            session: Read session.
            project_id: Project id.

        Returns:
            Counts, the size a delete for good frees, and the activities running now.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``.
        """
        load_project(session, project_id)
        tasks = select(func.count()).select_from(Task).where(Task.project_id == project_id)
        items = select(func.count()).select_from(Item).join(Task).where(Task.project_id == project_id)
        runs = (
            select(func.count())
            .select_from(BlockRun)
            .where(BlockRun.project_id == project_id, BlockRun.kind == BlockRunKind.BLOCK.value)
        )
        return DeleteImpact(
            tasks=count_rows(session, tasks),
            items=count_rows(session, items),
            runs=count_rows(session, runs),
            bytes=project_bytes(session, self._places, project_id),
            active_activities=active_activity_count(session, project_id),
        )

    def measure(self, session: Session, project_id: str) -> int:
        """Measure what a delete for good of a project frees (read it before ``move_to_trash``).

        Args:
            session: Read session.
            project_id: Project id.

        Returns:
            Bytes of its run files, activity folders and the blobs only it references.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``.
        """
        load_project(session, project_id)
        return project_bytes(session, self._places, project_id)

    def move_to_trash(self, session: Session, project_id: str, freed_bytes: int | None = None) -> ProjectView:
        """Move a project to the trash (idempotent); it keeps its data and frees its name.

        Args:
            session: Write session.
            project_id: Project id.
            freed_bytes: Its size measured by ``measure`` on a read session, so the writer does not walk
                folders; measured here when ``None``.

        Returns:
            The project.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``, or ``ACTIVITY_RUNNING`` while an activity or a block
                run of the project is active.
        """
        project = load_project(session, project_id)
        if project.deleted_at is None:
            count = active_activity_count(session, project_id) + active_run_count(session, project_id)
            if count:
                raise ProjectError(
                    ProjectErrorCode.ACTIVITY_RUNNING,
                    f"project {project_id} has a running activity; wait for it or cancel it first",
                    {"project_id": project_id, "count": count},
                )
            measured = (
                project_bytes(session, self._places, project_id) if freed_bytes is None else freed_bytes
            )
            project_state_row(session, project_id).trash_bytes = measured
            project.deleted_at = self._clock()
            session.flush()
        return to_view(project)

    def list_trash(self, session: Session, *, limit: int = DEFAULT_LIMIT, cursor: str | None = None) -> Page:
        """List the projects in the trash, the last moved first, with their sizes.

        Args:
            session: Read session.
            limit: Page size.
            cursor: Cursor of the previous page.

        Returns:
            A page of ``TrashedProjectView`` items.
        """
        query = select(Project).where(Project.deleted_at.is_not(None))
        page = paginate(
            session,
            query,
            id_column=Project.id,
            sortable=TRASH_SORT,
            sort="deleted_at",
            descending=True,
            limit=limit,
            cursor=cursor,
        )
        sizes = cached_trash_bytes(session, [row.id for row in page.items])
        return replace(
            page, items=[self._trashed_view(session, row, sizes.get(row.id)) for row in page.items]
        )

    def summary(self, session: Session) -> TrashSummary:
        """Count the projects in the trash and add up what emptying it frees.

        Args:
            session: Read session.

        Returns:
            The count and the bytes, from the cached sizes (a project without one is measured now).
        """
        count = count_rows(
            session, select(func.count()).select_from(Project).where(Project.deleted_at.is_not(None))
        )
        total = sum(cached_trash_bytes(session).values())
        total += sum(
            project_bytes(session, self._places, project_id) for project_id in unmeasured_trash_ids(session)
        )
        return TrashSummary(projects=count, bytes=total)

    def restore(self, session: Session, project_id: str, name: str | None = None) -> ProjectView:
        """Bring a project back from the trash (idempotent), under its own name or a new one.

        Args:
            session: Write session.
            project_id: Project id.
            name: New name, or ``None`` to keep its name.

        Returns:
            The restored project.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``, ``VALIDATION``, ``PROJECT_PURGE_PENDING`` when a delete
                for good of it was started, or ``PROJECT_NAME_TAKEN`` with a free ``suggestion``.
        """
        project = load_project(session, project_id)
        if project.deleted_at is None:
            return to_view(project)
        if (project_dir(self._places.workspace, project_id) / PURGE_MARKER).exists():
            raise ProjectError(
                ProjectErrorCode.PROJECT_PURGE_PENDING,
                f"project {project_id} is being deleted for good",
                {"project_id": project_id},
            )
        wanted = project.name if name is None else clean_name(name, "project")
        if project.archived_at is None:
            taken = taken_names(session, project_id)
            if wanted.casefold() in taken:
                raise ProjectError(
                    ProjectErrorCode.PROJECT_NAME_TAKEN,
                    f"a project named {wanted!r} already exists",
                    {"name": wanted, "suggestion": free_name(taken, wanted)},
                )
        project.name = wanted
        project.deleted_at = None
        project_state_row(session, project_id).trash_bytes = None
        project.updated_at = self._clock()
        session.flush()
        return to_view(project)

    def delete_for_good(self, database: Database, project_id: str) -> None:
        """Purge one project of the trash.

        Args:
            database: Workspace database.
            project_id: Project id.

        Raises:
            ProjectError: With ``PROJECT_NOT_FOUND``, ``PROJECT_NOT_IN_TRASH`` or ``ACTIVITY_RUNNING``.
            OSError: If another program keeps a file open; the next start finishes the purge.
        """
        purge_project(database, self._places, project_id)

    def empty(self, database: Database) -> int:
        """Purge every project of the trash, the first moved first.

        Args:
            database: Workspace database.

        Returns:
            The number of projects deleted for good.

        Raises:
            ProjectError: With ``ACTIVITY_RUNNING`` (nothing is deleted then).
            OSError: If another program keeps a file open; the next start finishes that purge.
        """
        database.read(ensure_workspace_idle)
        query = (
            select(Project.id).where(Project.deleted_at.is_not(None)).order_by(Project.deleted_at, Project.id)
        )
        ids = database.read(lambda session: list(session.scalars(query)))
        for project_id in ids:
            purge_project(database, self._places, project_id)
        return len(ids)

    def _trashed_view(self, session: Session, project: Project, cached: int | None) -> TrashedProjectView:
        """Build the view of a project in the trash.

        Args:
            session: Read session.
            project: Project row; ``deleted_at`` is set.
            cached: Its cached size, if any; measured now when ``None``.

        Returns:
            The view with its size.
        """
        return TrashedProjectView(
            id=project.id,
            name=project.name,
            description=project.description,
            archived=project.archived_at is not None,
            deleted_at=cast(datetime, project.deleted_at),
            bytes=project_bytes(session, self._places, project.id) if cached is None else cached,
        )
