"""Tests for vision_workflow_builder.storage.workflow_tables and the r0003 migration."""

from pathlib import Path

import pytest
from sqlalchemy import inspect
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_project_tables import add_project, run_command, table_names

from vision_workflow_builder.storage.engine import sqlite_url
from vision_workflow_builder.storage.migrate import current_revision, upgrade
from vision_workflow_builder.storage.workflow_tables import WorkflowVersion


def version(project_id: str, number: int, clock: FakeClock) -> WorkflowVersion:
    """Build a version row.

    Args:
        project_id: Owning project.
        number: Version number.
        clock: Fake clock.

    Returns:
        The row, not yet added to a session.
    """
    return WorkflowVersion(
        id=f"v{project_id}{number}",
        project_id=project_id,
        number=number,
        document={"schema_version": 1},
        content_hash="a" * 64,
        created_at=clock(),
    )


def test_migration_reverts_and_applies_again(tmp_path: Path) -> None:
    """r0003 can be reverted to r0002 and applied again (its schema is compared in test_project_tables)."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    run_command(url, "downgrade", "0002")
    assert current_revision(url) == "0002" and "workflow_versions" not in table_names(url)
    run_command(url, "upgrade", "head")
    assert "workflow_versions" in table_names(url)


def test_number_is_unique_per_project_and_positive(session: Session, clock: FakeClock) -> None:
    """The same number may repeat across projects, not within one, and must be at least 1."""
    first, second = add_project(session, clock, "A"), add_project(session, clock, "B")
    session.add_all([version(first.id, 1, clock), version(second.id, 1, clock)])
    session.flush()
    assert {index["name"] for index in inspect(session.get_bind()).get_indexes("workflow_versions")} == {
        "uq_workflow_versions_project_id_number"
    }
    duplicate = version(first.id, 1, clock)
    duplicate.id = "other"
    session.add(duplicate)
    with pytest.raises(IntegrityError):
        session.flush()
    session.rollback()
    session.add(version(first.id, 0, clock))
    with pytest.raises(IntegrityError):
        session.flush()
