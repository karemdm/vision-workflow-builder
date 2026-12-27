"""The project list of Home: search, state filter, sort, counts, size and the pipeline state word.

Contract: docs/design/13-slice1-contracts.md §7.1 (``GET /projects``), screen: docs/design/screens/home.md.

A page is read with keyset paging (``storage.pagination``), so rows added or removed between two page
requests never repeat or skip a row. The counts, the classes and the cached bytes of a whole page come
from three grouped queries, never one query per row. The pipeline state word needs the staleness of every
block (``orchestration.state.pipeline_state``), so it costs a few queries per project: it is computed for
the rows of the page only, and for every candidate project only when ``state`` asks for a pipeline word.
Projects in the trash never appear here (they have their own list in ``projects.trash``).

Decisions: ``bytes`` is the cached size of the run files (``block_runs.bytes_*``); the images and videos
are measured in the Storage screens, not per row. ``labeled_share`` is ``None`` until annotation tables
exist (S2). The search and sort follow the project list of karemdm/continuous-learning (Apache-2.0),
which filters by a case-insensitive substring of the name and description and sorts by name or date;
here the filter runs in SQL so a workspace with thousands of projects still pages.
"""

from collections.abc import Iterable
from dataclasses import dataclass, replace
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session

from vision_workflow_builder.orchestration.state import pipeline_state
from vision_workflow_builder.pipeline.run_states import BlockRunState
from vision_workflow_builder.pipeline.staleness import DerivedBlockState
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.project_tables import Project, ProjectClass, Task
from vision_workflow_builder.storage.run_tables import BlockRun

SORT_KEYS = {
    "name": Project.name,
    "created_at": Project.created_at,
    "updated_at": Project.updated_at,
}
MAX_QUERY_LENGTH = 200
RUNNING_STATES = frozenset(
    {BlockRunState.QUEUED.value, BlockRunState.WAITING_DEPS.value, BlockRunState.RUNNING.value}
)
NEEDS_RUN_STATES = frozenset(
    {
        DerivedBlockState.STALE.value,
        BlockRunState.CANCELLED.value,
        BlockRunState.OUTPUT_REMOVED.value,
    }
)
UP_TO_DATE_STATES = frozenset({DerivedBlockState.UP_TO_DATE.value, BlockRunState.DONE.value})


class PipelineWord(StrEnum):
    """The pipeline state of a whole project (home.md §5.2); the order is the order of precedence."""

    FAILED = "failed"
    RUNNING = "running"
    WAITING_FOR_YOU = "waiting_for_you"
    NEEDS_RUN = "needs_run"
    UP_TO_DATE = "up_to_date"
    NOT_RUN = "not_run"
    EMPTY = "empty"


class ProjectStateFilter(StrEnum):
    """What ``state`` accepts: a lifecycle (``active``, ``archived``, ``all``) or a pipeline word."""

    ACTIVE = "active"
    ARCHIVED = "archived"
    ALL = "all"
    FAILED = PipelineWord.FAILED.value
    RUNNING = PipelineWord.RUNNING.value
    WAITING_FOR_YOU = PipelineWord.WAITING_FOR_YOU.value
    NEEDS_RUN = PipelineWord.NEEDS_RUN.value
    UP_TO_DATE = PipelineWord.UP_TO_DATE.value
    NOT_RUN = PipelineWord.NOT_RUN.value
    EMPTY = PipelineWord.EMPTY.value


LIFECYCLE_FILTERS = frozenset(
    {ProjectStateFilter.ACTIVE, ProjectStateFilter.ARCHIVED, ProjectStateFilter.ALL}
)


@dataclass(frozen=True)
class ProjectCounts:
    """What a project holds.

    Attributes:
        tasks: Number of tasks.
        items: Number of images and video frames.
        classes: Number of active classes.
    """

    tasks: int
    items: int
    classes: int


@dataclass(frozen=True)
class ProjectSummary:
    """A project as the Home list shows it.

    Attributes:
        id: Project id.
        name: Name.
        description: Description, if any.
        archived: Whether the project is archived.
        created_at: Creation time.
        updated_at: Time of the last change.
        counts: Tasks, items and classes.
        labeled_share: Share of items with a human label from 0 to 1, ``None`` before annotation exists.
        pipeline_state: The pipeline state word.
        running_blocks: Blocks queued, waiting for their inputs or running ("Running 2").
        bytes: Cached bytes of the run files (inputs, outputs and temporary files).
    """

    id: str
    name: str
    description: str | None
    archived: bool
    created_at: datetime
    updated_at: datetime
    counts: ProjectCounts
    labeled_share: float | None
    pipeline_state: PipelineWord
    running_blocks: int
    bytes: int


def pipeline_word(states: Iterable[str]) -> tuple[PipelineWord, int]:
    """Collapse the states of a project's blocks into the word Home shows.

    Args:
        states: Block states of the latest canvas (``orchestration.state.BlockStateView.state``).

    Returns:
        The word and the number of blocks that are queued, waiting or running.
    """
    values = list(states)
    running = sum(state in RUNNING_STATES for state in values)
    if not values:
        return PipelineWord.EMPTY, 0
    if BlockRunState.FAILED.value in values:
        return PipelineWord.FAILED, running
    if running:
        return PipelineWord.RUNNING, running
    if BlockRunState.WAITING_USER.value in values:
        return PipelineWord.WAITING_FOR_YOU, 0
    if all(state == DerivedBlockState.NEVER_RUN.value for state in values):
        return PipelineWord.NOT_RUN, 0
    if all(state in UP_TO_DATE_STATES for state in values):
        return PipelineWord.UP_TO_DATE, 0
    return PipelineWord.NEEDS_RUN, 0


def project_words(session: Session, project_ids: Iterable[str]) -> dict[str, tuple[PipelineWord, int]]:
    """Read the pipeline word of each project from the state of its blocks.

    Args:
        session: Read session.
        project_ids: Projects to read.

    Returns:
        Project id to its word and running-block count.
    """
    return {
        project_id: pipeline_word(view.state for view in pipeline_state(session, project_id).blocks.values())
        for project_id in project_ids
    }


def search_query(
    state: ProjectStateFilter, text: str | None, include_archived: bool
) -> Select[tuple[Project]]:
    """Build the select of the projects outside the trash that match the lifecycle and the search text.

    Args:
        state: The ``state`` filter; a pipeline word lists active projects (archived too with
            ``include_archived``).
        text: Words to find in the name, description or id, ignoring case; blank means no search.
        include_archived: Whether archived projects are listed when ``state`` does not say.

    Returns:
        A ``select(Project)`` ready for paging.
    """
    query = select(Project).where(Project.deleted_at.is_(None))
    if state == ProjectStateFilter.ARCHIVED:
        query = query.where(Project.archived_at.is_not(None))
    elif state != ProjectStateFilter.ALL and not (include_archived and state not in LIFECYCLE_FILTERS):
        query = query.where(Project.archived_at.is_(None))
    needle = (text or "").strip()[:MAX_QUERY_LENGTH]
    if needle:
        query = query.where(
            or_(
                Project.name.icontains(needle, autoescape=True),
                Project.description.icontains(needle, autoescape=True),
                Project.id == needle,
            )
        )
    return query


def count_by_project(session: Session, query: Select[Any]) -> dict[str, int]:
    """Run a grouped query that returns ``(project_id, number)`` rows.

    Args:
        session: Read session.
        query: The grouped query.

    Returns:
        Project id to its number; projects without rows are missing.
    """
    return {project_id: int(value or 0) for project_id, value in session.execute(query)}


def task_counts(session: Session, project_ids: list[str]) -> tuple[dict[str, int], dict[str, int]]:
    """Count the tasks and the items of projects with one query.

    Args:
        session: Read session.
        project_ids: Projects of the page.

    Returns:
        Tasks per project and items per project (the cached ``tasks.item_count``).
    """
    tasks: dict[str, int] = {}
    items: dict[str, int] = {}
    query = (
        select(Task.project_id, func.count(), func.sum(Task.item_count))
        .where(Task.project_id.in_(project_ids))
        .group_by(Task.project_id)
    )
    for project_id, task_count, item_count in session.execute(query):
        tasks[project_id] = int(task_count)
        items[project_id] = int(item_count or 0)
    return tasks, items


def class_counts(session: Session, project_ids: list[str]) -> dict[str, int]:
    """Count the active classes of projects with one query.

    Args:
        session: Read session.
        project_ids: Projects of the page.

    Returns:
        Active classes per project.
    """
    return count_by_project(
        session,
        select(ProjectClass.project_id, func.count())
        .where(ProjectClass.project_id.in_(project_ids), ProjectClass.archived_at.is_(None))
        .group_by(ProjectClass.project_id),
    )


def cached_bytes(session: Session, project_ids: list[str]) -> dict[str, int]:
    """Add up the cached run-file sizes of projects with one query.

    Args:
        session: Read session.
        project_ids: Projects of the page.

    Returns:
        Cached input, output and temporary bytes per project.
    """
    return count_by_project(
        session,
        select(
            BlockRun.project_id,
            func.sum(BlockRun.bytes_input + BlockRun.bytes_output + BlockRun.bytes_tmp),
        )
        .where(BlockRun.project_id.in_(project_ids))
        .group_by(BlockRun.project_id),
    )


def summarise(
    session: Session, projects: list[Project], words: dict[str, tuple[PipelineWord, int]] | None = None
) -> list[ProjectSummary]:
    """Build the summaries of projects with grouped queries.

    Args:
        session: Read session.
        projects: Project rows, in the order to return.
        words: Pipeline words already read; the missing ones are read here.

    Returns:
        One summary per project, in the same order.
    """
    ids = [project.id for project in projects]
    tasks, items = task_counts(session, ids)
    classes = class_counts(session, ids)
    sizes = cached_bytes(session, ids)
    resolved = dict(words or {})
    resolved.update(project_words(session, [project_id for project_id in ids if project_id not in resolved]))
    return [
        ProjectSummary(
            id=project.id,
            name=project.name,
            description=project.description,
            archived=project.archived_at is not None,
            created_at=project.created_at,
            updated_at=project.updated_at,
            counts=ProjectCounts(
                tasks=tasks.get(project.id, 0),
                items=items.get(project.id, 0),
                classes=classes.get(project.id, 0),
            ),
            labeled_share=None,
            pipeline_state=resolved[project.id][0],
            running_blocks=resolved[project.id][1],
            bytes=sizes.get(project.id, 0),
        )
        for project in projects
    ]


class ProjectListing:
    """Reads the project list of Home; it never writes."""

    def list_summaries(
        self,
        session: Session,
        *,
        text: str | None = None,
        state: ProjectStateFilter = ProjectStateFilter.ACTIVE,
        include_archived: bool = False,
        sort: str = "created_at",
        descending: bool = True,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
    ) -> Page:
        """List projects outside the trash with their summaries, one page at a time.

        Args:
            session: Read session.
            text: Search text over name, description and id, ignoring case.
            state: A lifecycle (``active``, ``archived``, ``all``) or a pipeline word.
            include_archived: Whether archived projects are listed with a pipeline word filter.
            sort: One of ``name``, ``created_at`` and ``updated_at``.
            descending: Whether to sort in descending order.
            limit: Page size.
            cursor: Cursor of the previous page.

        Returns:
            A page of ``ProjectSummary`` items; ``total`` counts every match.

        Raises:
            InvalidPageRequestError: For a sort key or a limit that is not allowed.
            InvalidCursorError: For a cursor that is malformed or made for another sort.
        """
        query = search_query(state, text, include_archived)
        words: dict[str, tuple[PipelineWord, int]] = {}
        if state not in LIFECYCLE_FILTERS:
            words = project_words(session, list(session.scalars(query.with_only_columns(Project.id))))
            wanted = [project_id for project_id, (word, _) in words.items() if word.value == state.value]
            query = query.where(Project.id.in_(wanted))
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
        return replace(page, items=summarise(session, page.items, words))
