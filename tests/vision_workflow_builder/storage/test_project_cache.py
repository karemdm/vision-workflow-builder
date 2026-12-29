"""Tests for vision_workflow_builder.storage.project_cache."""

from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_project_tables import add_project

from vision_workflow_builder.storage.project_cache import (
    mark_project_changed,
    project_state_row,
    take_marked_projects,
)


def test_marks_collect_per_session_until_taken(session: Session) -> None:
    """Marked projects are kept once each and handed over a single time."""
    mark_project_changed(session, "a")
    mark_project_changed(session, "a")
    mark_project_changed(session, "b")
    assert take_marked_projects(session) == {"a", "b"}
    assert take_marked_projects(session) == set()


def test_state_row_is_added_once_as_unknown(session: Session, clock: FakeClock) -> None:
    """A project without a cache row gets an unknown one; the next call finds the same row."""
    project = add_project(session, clock)
    row = project_state_row(session, project.id)
    assert (row.pipeline_word, row.running_blocks, row.trash_bytes) == (None, 0, None)
    session.flush()
    assert project_state_row(session, project.id) is row
