"""Tests for vision_workflow_builder.projects.revision."""

from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.projects.revision import bump_store_revision
from vision_workflow_builder.projects.service import ProjectService
from vision_workflow_builder.storage.project_tables import Project


def test_bump_adds_one_to_that_project_only(session: Session, clock: FakeClock) -> None:
    """Each call adds one to the given project and leaves the others alone."""
    service = ProjectService(clock)
    first = service.create(session, "A").id
    second = service.create(session, "B").id
    bump_store_revision(session, first)
    bump_store_revision(session, first)
    session.expire_all()
    assert [session.get(Project, pid).store_revision for pid in (first, second)] == [2, 0]  # type: ignore[union-attr]
