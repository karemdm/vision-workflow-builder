"""Keep the cached pipeline word of each project (``project_states``) equal to what the block states say.

Scale audit of 2026-12-29 (issue 355): the Home list computed ``pipeline_state`` for every row, and for
every project when it filtered by a pipeline word. The word is now stored per project and read with one
query; ``projects.listing`` still computes it for a project whose word is unknown (``NULL``).

Decision: **one source of truth, recomputed on commit.** ``ProjectStateCache`` listens to the sessions of
the workspace database, like ``live_events.RunEventRecorder``. Each flush records the projects whose word
may have changed; when the outermost transaction commits, each of them is recomputed with
``pipeline_state`` (the same function ``GET …/pipeline/state`` answers with) in that same transaction. A
project is recorded when the flush:

- inserts, changes or deletes one of its block runs (start, finish, fail, cancel, output removed,
  reconcile, lazy conversion), except a change of the cached file sizes only;
- inserts or changes a canvas version or an item graph version of it;
- inserts the project, or changes its ``store_revision`` or ``deleted_at`` (trash and restore);
- inserts, changes or deletes a model its canvas versions name (a Predict node's model);

and when Core code marks it (``storage.project_cache.mark_project_changed``, used by the atomic
``store_revision`` bump of imports and class changes). Recording too much costs one recomputation; a
recomputation that fails leaves the word unknown, so readers compute it instead of showing a stale word.

Projects whose word is unknown after an upgrade (migration 0016 cannot run application code) are filled by
``fill_unknown_words`` after start: each chunk is computed on a read session and stored only where the word
is still unknown, so a concurrent commit, whose own recomputation is newer, always wins.
"""

import logging
import threading
from collections.abc import Callable
from functools import partial
from typing import Protocol

from sqlalchemy import Text, cast, event, inspect, or_, select
from sqlalchemy.orm import Session, sessionmaker

from vision_workflow_builder.orchestration.state import pipeline_state
from vision_workflow_builder.pipeline.project_words import PipelineWord, pipeline_word
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion
from vision_workflow_builder.storage.project_cache import project_state_row, take_marked_projects
from vision_workflow_builder.storage.project_tables import Project, ProjectState
from vision_workflow_builder.storage.run_tables import BlockRun
from vision_workflow_builder.storage.workflow_tables import WorkflowVersion

LOGGER = logging.getLogger(__name__)
PROJECTS_KEY = "vwb_state_projects"
"""Key of ``Session.info`` that holds the projects recorded in the open transaction."""
MODELS_KEY = "vwb_state_models"
"""Key of ``Session.info`` that holds the models changed in the open transaction."""
SESSION_EVENTS = ("after_flush", "before_commit", "after_rollback")
SIZE_COLUMNS = frozenset({"bytes_input", "bytes_output", "bytes_tmp"})
"""Block run columns that never change a word (``run_files.refresh_sizes`` writes them often)."""
PROJECT_COLUMNS = frozenset({"store_revision", "deleted_at"})
FILL_CHUNK = 50
"""Projects computed per read and stored per write by ``fill_unknown_words``."""

type Target = sessionmaker[Session] | Session
type Word = tuple[PipelineWord, int]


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


def changed_columns(row: object) -> set[str]:
    """Name the columns of a pending row whose value changed in this flush.

    Args:
        row: A row held by the session.

    Returns:
        The changed attribute names.
    """
    state = inspect(row, raiseerr=False)
    if state is None:
        return set()
    return {attr.key for attr in state.attrs if attr.history.has_changes()}


def recorded_project(row: object, is_new: bool, is_deleted: bool) -> str | None:
    """Tell which project's word a flushed row may change.

    Args:
        row: A row of the flush.
        is_new: Whether the flush inserts it.
        is_deleted: Whether the flush deletes it.

    Returns:
        The project id, or ``None`` when the row cannot change a word.
    """
    if isinstance(row, BlockRun):
        touched = is_new or is_deleted or bool(changed_columns(row) - SIZE_COLUMNS)
        return row.project_id if touched else None
    if isinstance(row, PipelineVersion | WorkflowVersion):
        return row.project_id
    if isinstance(row, Project) and not is_deleted:
        return row.id if is_new or changed_columns(row) & PROJECT_COLUMNS else None
    return None


def projects_using_models(session: Session, model_ids: set[str]) -> set[str]:
    """Find the projects whose canvas versions name one of some models.

    Args:
        session: Open session.
        model_ids: Model ids.

    Returns:
        Project ids (a superset: any version, any mention of the id in the document).
    """
    if not model_ids:
        return set()
    text = cast(PipelineVersion.document, Text)
    query = (
        select(PipelineVersion.project_id)
        .where(or_(*(text.contains(model_id, autoescape=True) for model_id in sorted(model_ids))))
        .distinct()
    )
    return set(session.scalars(query))


def compute_word(session: Session, project_id: str) -> Word:
    """Compute a project's pipeline word from the state of its blocks.

    Args:
        session: Open session.
        project_id: Project identifier.

    Returns:
        The word and the number of blocks queued, waiting or running.

    Raises:
        ProjectError: With ``project_not_found``.
    """
    return pipeline_word(view.state for view in pipeline_state(session, project_id).blocks.values())


def safe_word(session: Session, project_id: str) -> Word | None:
    """Compute a project's word, logging instead of raising.

    Args:
        session: Open session.
        project_id: Project identifier.

    Returns:
        The word, or ``None`` when it could not be computed.
    """
    try:
        return compute_word(session, project_id)
    except Exception:
        LOGGER.exception("the pipeline word of project %s could not be computed", project_id)
        return None


def store_word(session: Session, project_id: str, word: Word | None) -> None:
    """Write a project's cached word (``None`` stores it as unknown).

    Args:
        session: Write session.
        project_id: An existing project.
        word: The word and running-block count.
    """
    row = project_state_row(session, project_id)
    row.pipeline_word = None if word is None else word[0].value
    row.running_blocks = 0 if word is None else word[1]


def refresh_project_state(session: Session, project_id: str) -> Word | None:
    """Recompute and store a project's cached word inside the caller's write transaction.

    Args:
        session: Write session.
        project_id: Project identifier; a project that no longer exists is ignored.

    Returns:
        The stored word, or ``None`` for a missing project or a word that could not be computed.
    """
    if session.get(Project, project_id) is None:
        return None
    word = safe_word(session, project_id)
    store_word(session, project_id, word)
    return word


class ProjectStateCache:
    """Records on flush the projects whose word may change and recomputes them on commit."""

    def install(self, target: Target) -> None:
        """Listen to a session factory's sessions, or to one session.

        Args:
            target: The workspace session factory (the writer's sessions come from it) or a session.
        """
        for name in SESSION_EVENTS:
            event.listen(target, name, getattr(self, name))

    def uninstall(self, target: Target) -> None:
        """Stop listening.

        Args:
            target: The factory or session given to ``install``.
        """
        for name in SESSION_EVENTS:
            event.remove(target, name, getattr(self, name))

    def after_flush(self, session: Session, flush_context: object) -> None:
        """Record the projects and models of the rows a flush wrote (pre-flush state still visible).

        Args:
            session: The flushing session.
            flush_context: Unused flush details.
        """
        projects: set[str] = session.info.setdefault(PROJECTS_KEY, set())
        models: set[str] = session.info.setdefault(MODELS_KEY, set())
        new, deleted = set(session.new), set(session.deleted)
        for row in [*new, *session.dirty, *deleted]:
            if isinstance(row, ModelRecord):
                models.add(row.id)
                continue
            project_id = recorded_project(row, row in new, row in deleted)
            if project_id is not None:
                projects.add(project_id)

    def before_commit(self, session: Session) -> None:
        """Recompute the recorded projects in the committing transaction (outermost commit only).

        Args:
            session: The committing session.
        """
        if session.in_nested_transaction():
            return
        session.flush()
        projects: set[str] = session.info.pop(PROJECTS_KEY, set())
        projects |= take_marked_projects(session)
        projects |= projects_using_models(session, session.info.pop(MODELS_KEY, set()))
        for project_id in sorted(projects):
            refresh_project_state(session, project_id)

    def after_rollback(self, session: Session) -> None:
        """Forget what the rolled-back transaction recorded.

        Args:
            session: The session.
        """
        session.info.pop(PROJECTS_KEY, None)
        session.info.pop(MODELS_KEY, None)
        take_marked_projects(session)


def unknown_project_ids(session: Session, after: str, limit: int) -> list[str]:
    """List projects outside the trash whose word is unknown, by id.

    Args:
        session: Read session.
        after: Only ids greater than this one.
        limit: Most ids returned.

    Returns:
        Project ids, ascending.
    """
    query = (
        select(Project.id)
        .outerjoin(ProjectState, ProjectState.project_id == Project.id)
        .where(Project.deleted_at.is_(None), ProjectState.pipeline_word.is_(None), Project.id > after)
        .order_by(Project.id)
        .limit(limit)
    )
    return list(session.scalars(query))


def compute_words(session: Session, project_ids: list[str]) -> dict[str, Word]:
    """Compute the words of some projects, skipping the ones that fail.

    Args:
        session: Read session.
        project_ids: Projects.

    Returns:
        Project id to its word, for the projects that could be computed.
    """
    words: dict[str, Word] = {}
    for project_id in project_ids:
        word = safe_word(session, project_id)
        if word is not None:
            words[project_id] = word
    return words


def store_if_unknown(session: Session, words: dict[str, Word]) -> int:
    """Store words computed on a read session where the cached word is still unknown.

    Args:
        session: Write session.
        words: Project id to its word.

    Returns:
        The number of words stored.
    """
    stored = 0
    for project_id, word in words.items():
        if session.get(Project, project_id) is None:
            continue
        row = project_state_row(session, project_id)
        if row.pipeline_word is None:
            store_word(session, project_id, word)
            stored += 1
    return stored


def fill_unknown_words(database: Database, stop: threading.Event | None = None) -> int:
    """Compute every unknown word, a chunk at a time, without holding the writer while computing.

    Args:
        database: Workspace database.
        stop: Set to end early (the server stops).

    Returns:
        The number of words stored.
    """
    after, stored = "", 0
    while stop is None or not stop.is_set():
        ids = database.read(partial(unknown_project_ids, after=after, limit=FILL_CHUNK))
        if not ids:
            break
        words = database.read(partial(compute_words, project_ids=ids))
        stored += database.write(partial(store_if_unknown, words=words))
        after = ids[-1]
    return stored
