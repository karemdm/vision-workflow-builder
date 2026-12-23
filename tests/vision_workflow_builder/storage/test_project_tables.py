"""Tests for vision_workflow_builder.storage.project_tables and the r0002 migration."""

from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import MetaData, create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool
from tests.vision_workflow_builder.conftest import FakeClock

from vision_workflow_builder.storage.base import NAMING_CONVENTION, Base
from vision_workflow_builder.storage.engine import sqlite_url
from vision_workflow_builder.storage.migrate import build_config, current_revision, upgrade
from vision_workflow_builder.storage.project_tables import (
    Item,
    ItemGroup,
    ItemGroupMember,
    Job,
    Project,
    ProjectClass,
    Task,
    Video,
)

NEW_TABLES = {
    "projects",
    "project_classes",
    "tasks",
    "videos",
    "jobs",
    "items",
    "item_groups",
    "item_group_members",
}
HASH = "a" * 64


def run_command(url: str, action: str, revision: str) -> None:
    """Run an Alembic upgrade or downgrade on a database.

    Args:
        url: Database URL.
        action: ``upgrade`` or ``downgrade``.
        revision: Target revision.
    """
    engine = create_engine(url, poolclass=NullPool)
    with engine.connect() as connection:
        config = build_config()
        config.attributes["connection"] = connection
        getattr(command, action)(config, revision)
        connection.commit()
    engine.dispose()


def table_names(url: str) -> set[str]:
    """List the tables of a database.

    Args:
        url: Database URL.

    Returns:
        Table names.
    """
    engine = create_engine(url, poolclass=NullPool)
    names = set(inspect(engine).get_table_names())
    engine.dispose()
    return names


def test_migration_matches_the_models(tmp_path: Path) -> None:
    """The migrated schema has no difference from the declared tables."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    declared = MetaData(naming_convention=NAMING_CONVENTION)
    for table in Base.metadata.sorted_tables:
        if table.name in NEW_TABLES | {"activity_records", "events"}:  # other tests add tables to Base
            table.to_metadata(declared)
    engine = create_engine(url, poolclass=NullPool)
    with engine.connect() as connection:
        differences = compare_metadata(MigrationContext.configure(connection), declared)
    engine.dispose()
    assert differences == []


def test_downgrade_and_upgrade_again(tmp_path: Path) -> None:
    """r0002 can be reverted to r0001 and applied again, keeping r0001 tables."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    assert table_names(url) >= NEW_TABLES
    run_command(url, "downgrade", "0001")
    assert current_revision(url) == "0001"
    remaining = table_names(url)
    assert NEW_TABLES.isdisjoint(remaining) and {"activity_records", "events"} <= remaining
    run_command(url, "upgrade", "head")
    assert current_revision(url) == "0002"
    assert table_names(url) >= NEW_TABLES


def test_indexes_back_every_sort_key(session: Session) -> None:
    """Each whitelisted sort key has a composite index ending in the id (or a unique position)."""
    inspector = inspect(session.get_bind())

    def indexed(table: str) -> set[tuple[str, ...]]:
        return {tuple(index["column_names"]) for index in inspector.get_indexes(table)}

    assert {("name", "id"), ("created_at", "id"), ("updated_at", "id")} <= indexed("projects")
    assert {("project_id", "created_at", "id"), ("project_id", "name", "id")} <= indexed("tasks")
    assert {("task_id", "sequence", "id"), ("task_id", "updated_at", "id")} <= indexed("jobs")
    assert ("task_id", "position") in indexed("items")


def add_project(session: Session, clock: FakeClock, name: str = "P") -> Project:
    """Insert a project.

    Args:
        session: Session.
        clock: Fake clock.
        name: Project name.

    Returns:
        The project row.
    """
    now = clock()
    project = Project(id=f"p-{name}", name=name, created_at=now, updated_at=now)
    session.add(project)
    session.flush()
    return project


def test_active_name_is_unique_but_archived_names_are_free(session: Session, clock: FakeClock) -> None:
    """The partial unique index applies to active projects only."""
    first = add_project(session, clock, "A")
    first.archived_at = clock()
    session.flush()
    session.add(Project(id="second", name="A", created_at=clock(), updated_at=clock()))
    session.flush()
    session.add(Project(id="third", name="A", created_at=clock(), updated_at=clock()))
    with pytest.raises(IntegrityError):
        session.flush()


def test_deleting_a_project_cascades(session: Session, clock: FakeClock) -> None:
    """Deleting a project removes classes, tasks, videos, jobs, items, groups and memberships."""
    project = add_project(session, clock)
    now = clock()
    session.add(ProjectClass(id="c", project_id=project.id, name="car", position=0))
    session.add(Task(id="t", project_id=project.id, name="T", source_kind="video", job_size=50, item_count=1))
    session.flush()
    session.add(Video(id="v", task_id="t", blob_hash=HASH, size_bytes=1, source_name="v.mp4"))
    session.add(
        Job(
            id="j",
            task_id="t",
            sequence=0,
            start_position=0,
            item_count=1,
            stage="annotation",
            state="new",
            created_at=now,
            updated_at=now,
        )
    )
    session.flush()
    session.add(
        Item(
            id="i",
            task_id="t",
            kind="frame",
            position=0,
            blob_hash=HASH,
            size_bytes=1,
            source_name="f",
            video_id="v",
            frame_index=0,
            timestamp_seconds=0.0,
        )
    )
    session.add(ItemGroup(id="g", project_id=project.id, kind="video"))
    session.flush()
    session.add(ItemGroupMember(group_id="g", item_id="i"))
    session.flush()
    session.delete(project)
    session.flush()
    for model in (ProjectClass, Task, Video, Job, Item, ItemGroup, ItemGroupMember):
        assert session.query(model).count() == 0


def test_item_positions_are_unique_per_task(session: Session, clock: FakeClock) -> None:
    """Two items of a task cannot share a position."""
    project = add_project(session, clock)
    session.add(
        Task(id="t", project_id=project.id, name="T", source_kind="folder", job_size=50, item_count=2)
    )
    session.flush()
    for name in ("a", "b"):
        session.add(
            Item(
                id=name, task_id="t", kind="image", position=0, blob_hash=HASH, size_bytes=1, source_name=name
            )
        )
    with pytest.raises(IntegrityError):
        session.flush()


def test_foreign_keys_are_enforced(session: Session) -> None:
    """A task cannot point at a missing project."""
    session.execute(text("PRAGMA foreign_keys"))
    session.add(Task(id="t", project_id="missing", name="T", source_kind="folder", job_size=50, item_count=0))
    with pytest.raises(IntegrityError):
        session.flush()
