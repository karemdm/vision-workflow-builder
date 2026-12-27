"""Tests for vision_workflow_builder.storage.pipeline_tables and the r0011 migration."""

from pathlib import Path

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_project_tables import add_project, run_command, table_names

from vision_workflow_builder.storage.engine import sqlite_url
from vision_workflow_builder.storage.migrate import current_revision, upgrade
from vision_workflow_builder.storage.pipeline_tables import PipelineVersion


def version(project_id: str, number: int, clock: FakeClock) -> PipelineVersion:
    """Build a canvas version row.

    Args:
        project_id: Owning project.
        number: Version number.
        clock: Fake clock.

    Returns:
        The row, not yet added to a session.
    """
    return PipelineVersion(
        id=f"v{project_id}{number}",
        project_id=project_id,
        number=number,
        document={"schema_version": 1, "nodes": [], "edges": []},
        content_hash="b" * 64,
        created_at=clock(),
    )


def test_migration_reverts_with_data_and_applies_again(tmp_path: Path) -> None:
    """r0011 drops the canvas versions on downgrade to r0010 and creates the table again on upgrade."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    engine = create_engine(url, poolclass=NullPool)
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p', 'P', :now, :now)"),
            {"now": "2026-12-27 00:00:00.000000"},
        )
        connection.execute(
            text(
                "INSERT INTO pipeline_versions (id, project_id, number, document, content_hash, created_at) "
                "VALUES ('v', 'p', 1, '{}', :hash, '2026-12-27 00:00:00.000000')"
            ),
            {"hash": "b" * 64},
        )
    engine.dispose()
    run_command(url, "downgrade", "0010")
    assert current_revision(url) == "0010" and "pipeline_versions" not in table_names(url)
    assert "projects" in table_names(url)
    run_command(url, "upgrade", "head")
    assert "pipeline_versions" in table_names(url)


def test_numbers_are_unique_per_project_and_cascade_with_it(session: Session, clock: FakeClock) -> None:
    """A project cannot hold two canvas versions with one number; deleting it deletes its versions."""
    removed = add_project(session, clock, "A")
    session.add(version(removed.id, 1, clock))
    session.flush()
    session.delete(removed)
    session.flush()
    assert session.query(PipelineVersion).count() == 0
    kept = add_project(session, clock, "B")
    session.add(version(kept.id, 1, clock))
    session.flush()
    duplicate = version(kept.id, 1, clock)
    duplicate.id = "other"
    session.add(duplicate)
    with pytest.raises(IntegrityError):
        session.flush()
