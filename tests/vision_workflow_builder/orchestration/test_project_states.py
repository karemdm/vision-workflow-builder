"""Tests for vision_workflow_builder.orchestration.project_states: the cached pipeline word stays correct."""

import threading
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.orchestration.test_fingerprints import (
    IMPORT_NODE,
    PREDICT_NODE,
    add_model,
    canvas,
)
from tests.vision_workflow_builder.storage.test_pipeline_tables import version as canvas_version
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run
from tests.vision_workflow_builder.storage.test_workflow_tables import version as graph_version

from vision_workflow_builder.orchestration import project_states
from vision_workflow_builder.orchestration.project_states import (
    ProjectStateCache,
    compute_word,
    fill_unknown_words,
    refresh_project_state,
    store_if_unknown,
)
from vision_workflow_builder.pipeline.project_words import PipelineWord
from vision_workflow_builder.projects.revision import bump_store_revision
from vision_workflow_builder.storage.model_tables import ModelRecord
from vision_workflow_builder.storage.project_tables import Project, ProjectState

PROJECT = "p-P"
STALE = "stale-marker"
"""A word no computation gives: a row still holding it was not recomputed."""


@pytest.fixture
def cached(session: Session) -> Iterator[Session]:
    """Listen to the test session with the cache.

    Args:
        session: The migrated test session.

    Yields:
        The same session, listened to.
    """
    cache = ProjectStateCache()
    cache.install(session)
    yield session
    cache.uninstall(session)


def stored(session: Session, project_id: str = PROJECT) -> tuple[str | None, int]:
    """Read a project's cached word as committed.

    Args:
        session: Session.
        project_id: Project.

    Returns:
        The stored word and running-block count.
    """
    session.expire_all()
    row = session.get(ProjectState, project_id)
    assert row is not None
    return row.pipeline_word, row.running_blocks


def corrupt(session: Session, project_id: str = PROJECT) -> None:
    """Overwrite a project's cached word with a marker and commit, without recording the project.

    Args:
        session: Session.
        project_id: Project.
    """
    row = session.get(ProjectState, project_id)
    assert row is not None
    row.pipeline_word = STALE
    session.commit()


def drawn_project(session: Session, clock: FakeClock, *nodes: dict[str, Any]) -> None:
    """Commit a project with a canvas of some nodes.

    Args:
        session: Listened session.
        clock: Fake clock.
        *nodes: Canvas nodes.
    """
    add_project(session, clock)
    row = canvas_version(PROJECT, 1, clock)
    row.document = canvas(*nodes)
    session.add(row)
    session.commit()


def test_a_new_project_and_its_canvas_save_store_the_word(cached: Session, clock: FakeClock) -> None:
    """A new project is empty; saving a canvas with a block makes it not run yet."""
    add_project(cached, clock)
    cached.commit()
    assert stored(cached) == (PipelineWord.EMPTY.value, 0)
    row = canvas_version(PROJECT, 1, clock)
    row.document = canvas(IMPORT_NODE)
    cached.add(row)
    cached.commit()
    assert stored(cached) == (PipelineWord.NOT_RUN.value, 0)


@pytest.mark.parametrize(
    ("states", "word", "running"),
    [
        (["queued"], PipelineWord.RUNNING, 1),
        (["queued", "running"], PipelineWord.RUNNING, 1),
        (["queued", "failed"], PipelineWord.FAILED, 0),
        (["queued", "cancelled"], PipelineWord.NEEDS_RUN, 0),
        (["queued", "waiting_user"], PipelineWord.WAITING_FOR_YOU, 0),
    ],
)
def test_block_run_start_and_end_update_the_word(
    cached: Session, clock: FakeClock, states: list[str], word: PipelineWord, running: int
) -> None:
    """Each committed state of a run (start, run, fail, cancel, wait) leaves the word pipeline_state gives."""
    drawn_project(cached, clock, IMPORT_NODE)
    run = block_run(PROJECT, clock, block_id="imp", state=states[0])
    cached.add(run)
    cached.commit()
    for state in states[1:]:
        run.state = state
        cached.commit()
    assert stored(cached) == (word.value, running)
    assert compute_word(cached, PROJECT) == (word, running)


def test_deleting_a_run_recomputes_the_word(cached: Session, clock: FakeClock) -> None:
    """A run row that goes (a cleared history) gives the project its word without it."""
    drawn_project(cached, clock, IMPORT_NODE)
    run = block_run(PROJECT, clock, block_id="imp", state="failed")
    cached.add(run)
    cached.commit()
    cached.delete(run)
    cached.commit()
    assert stored(cached) == (PipelineWord.NOT_RUN.value, 0)


def test_a_change_of_cached_file_sizes_only_does_not_recompute(cached: Session, clock: FakeClock) -> None:
    """Refreshing a run's byte counts leaves the word alone; any other column recomputes it."""
    drawn_project(cached, clock, IMPORT_NODE)
    run = block_run(PROJECT, clock, block_id="imp", state="failed")
    cached.add(run)
    cached.commit()
    corrupt(cached)
    run.bytes_output = 10
    cached.commit()
    assert stored(cached)[0] == STALE
    run.error = {"code": "x"}
    cached.commit()
    assert stored(cached)[0] == PipelineWord.FAILED.value


@pytest.mark.parametrize("field", ["deleted_at", "store_revision"])
def test_trash_restore_and_store_changes_recompute(cached: Session, clock: FakeClock, field: str) -> None:
    """Moving to the trash, restoring and an ORM ``store_revision`` change record the project."""
    drawn_project(cached, clock, IMPORT_NODE)
    corrupt(cached)
    project = cached.get(Project, PROJECT)
    assert project is not None
    setattr(project, field, clock() if field == "deleted_at" else 7)
    cached.commit()
    assert stored(cached)[0] == PipelineWord.NOT_RUN.value


def test_a_project_rename_does_not_recompute(cached: Session, clock: FakeClock) -> None:
    """Columns the word does not read never record the project."""
    drawn_project(cached, clock, IMPORT_NODE)
    corrupt(cached)
    project = cached.get(Project, PROJECT)
    assert project is not None
    project.name = "Renamed"
    cached.commit()
    assert stored(cached)[0] == STALE


def test_the_core_store_revision_bump_marks_the_project(cached: Session, clock: FakeClock) -> None:
    """An import or class change bumps the revision with a Core update and still refreshes the word."""
    drawn_project(cached, clock, IMPORT_NODE)
    corrupt(cached)
    bump_store_revision(cached, PROJECT)
    cached.commit()
    assert stored(cached)[0] == PipelineWord.NOT_RUN.value


def test_an_item_graph_version_recomputes(cached: Session, clock: FakeClock) -> None:
    """Saving an item graph version (a Predict node may run the latest one) records the project."""
    drawn_project(cached, clock, IMPORT_NODE)
    corrupt(cached)
    cached.add(graph_version(PROJECT, 1, clock))
    cached.commit()
    assert stored(cached)[0] == PipelineWord.NOT_RUN.value


def test_a_model_change_recomputes_the_projects_whose_canvas_names_it(
    cached: Session, clock: FakeClock
) -> None:
    """Deleting a model refreshes the projects that pick it, and only those."""
    add_model(cached)
    drawn_project(cached, clock, IMPORT_NODE, PREDICT_NODE)
    other = add_project(cached, clock, "Other")
    cached.commit()
    corrupt(cached)
    corrupt(cached, other.id)
    model = cached.get(ModelRecord, "m1")
    cached.delete(model)
    cached.commit()
    assert stored(cached)[0] == PipelineWord.NOT_RUN.value
    assert stored(cached, other.id)[0] == STALE


def test_a_rolled_back_change_records_nothing(cached: Session, clock: FakeClock) -> None:
    """What a transaction recorded is forgotten when it rolls back, Core marks included."""
    drawn_project(cached, clock, IMPORT_NODE)
    corrupt(cached)
    cached.add(block_run(PROJECT, clock, block_id="imp", state="failed"))
    cached.flush()
    bump_store_revision(cached, PROJECT)
    cached.rollback()
    project = cached.get(Project, PROJECT)
    assert project is not None
    project.name = "Renamed"
    cached.commit()
    assert stored(cached)[0] == STALE


def test_savepoints_recompute_once_at_the_outer_commit(cached: Session, clock: FakeClock) -> None:
    """A writer task's savepoint does not recompute; the batch commit does, with every task's change."""
    drawn_project(cached, clock, IMPORT_NODE)
    corrupt(cached)
    with cached.begin_nested():
        cached.add(block_run(PROJECT, clock, block_id="imp", state="failed"))
    row = cached.get(ProjectState, PROJECT)
    assert row is not None and row.pipeline_word == STALE
    cached.commit()
    assert stored(cached) == (PipelineWord.FAILED.value, 0)


def test_a_word_that_cannot_be_computed_is_stored_unknown(
    cached: Session, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A failing computation never breaks the commit and never leaves a stale word behind."""
    drawn_project(cached, clock, IMPORT_NODE)

    def broken(session: Session, project_id: str) -> None:
        raise RuntimeError(project_id)

    monkeypatch.setattr(project_states, "compute_word", broken)
    cached.add(block_run(PROJECT, clock, block_id="imp", state="failed"))
    cached.commit()
    assert stored(cached) == (None, 0)


def test_a_missing_project_is_ignored(session: Session) -> None:
    """Refreshing a project that no longer exists writes nothing."""
    assert refresh_project_state(session, "gone") is None
    assert session.get(ProjectState, "gone") is None


def test_uninstall_stops_the_cache(session: Session, clock: FakeClock) -> None:
    """Without the listener a commit leaves no cache row (readers then compute the word)."""
    cache = ProjectStateCache()
    cache.install(session)
    cache.uninstall(session)
    add_project(session, clock)
    session.commit()
    assert session.get(ProjectState, PROJECT) is None


class SessionDatabase:
    """Runs reads and writes on one session, committing after each write (a stand-in for the writer)."""

    def __init__(self, session: Session, before_write: Callable[[], None] | None = None) -> None:
        """Keep the session.

        Args:
            session: Session.
            before_write: Called before each write, to simulate a concurrent commit.
        """
        self.session = session
        self.before_write = before_write

    def read[T](self, function: Callable[[Session], T]) -> T:
        """Run a read.

        Args:
            function: Callable that receives the session.

        Returns:
            Its result.
        """
        return function(self.session)

    def write[T](self, function: Callable[[Session], T]) -> T:
        """Run a write and commit it.

        Args:
            function: Callable that receives the session.

        Returns:
            Its result.
        """
        if self.before_write is not None:
            self.before_write()
        result = function(self.session)
        self.session.commit()
        return result


def test_fill_computes_unknown_words_by_chunks_and_skips_the_trash(
    session: Session, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Projects without a known word get one, a chunk at a time; trashed projects wait for restore."""
    monkeypatch.setattr(project_states, "FILL_CHUNK", 1)
    for name in ("A", "B", "T"):
        add_project(session, clock, name)
    trashed = session.get(Project, "p-T")
    assert trashed is not None
    trashed.deleted_at = clock()
    session.add(ProjectState(project_id="p-B", pipeline_word=None, running_blocks=0))
    session.commit()
    assert fill_unknown_words(SessionDatabase(session)) == 2
    assert stored(session, "p-A") == stored(session, "p-B") == (PipelineWord.EMPTY.value, 0)
    assert session.get(ProjectState, "p-T") is None


def test_fill_never_overwrites_a_word_a_concurrent_commit_stored(session: Session, clock: FakeClock) -> None:
    """A word computed on a read is dropped when the cache learned a newer one meanwhile."""
    add_project(session, clock)
    session.commit()

    def concurrent() -> None:
        session.add(
            ProjectState(project_id=PROJECT, pipeline_word=PipelineWord.FAILED.value, running_blocks=0)
        )
        session.commit()

    assert fill_unknown_words(SessionDatabase(session, concurrent)) == 0
    assert stored(session) == (PipelineWord.FAILED.value, 0)
    assert store_if_unknown(session, {"gone": (PipelineWord.EMPTY, 0)}) == 0


def test_fill_skips_words_it_cannot_compute_and_ends_when_stopped(
    session: Session, clock: FakeClock, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A failing project is passed over (no endless loop); a set stop event ends the fill at once."""
    add_project(session, clock)
    session.commit()
    stop = threading.Event()
    stop.set()
    assert fill_unknown_words(SessionDatabase(session), stop) == 0

    def broken(session: Session, project_id: str) -> None:
        raise RuntimeError(project_id)

    monkeypatch.setattr(project_states, "compute_word", broken)
    assert fill_unknown_words(SessionDatabase(session)) == 0
    assert session.get(ProjectState, PROJECT) is None
