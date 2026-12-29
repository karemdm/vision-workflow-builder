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

from vision_workflow_builder.storage import project_tables
from vision_workflow_builder.storage.base import NAMING_CONVENTION, Base
from vision_workflow_builder.storage.engine import sqlite_url
from vision_workflow_builder.storage.migrate import build_config, current_revision, head_revision, upgrade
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
    model.__table__.name
    for model in vars(project_tables).values()
    if isinstance(model, type) and issubclass(model, Base) and model is not Base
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
        if table.name in NEW_TABLES | {
            "activity_records",
            "events",
            "workflow_versions",
            "pipeline_versions",
            "models",
            "project_models",
            "pipeline_runs",
            "block_runs",
            "block_run_inputs",
            "artifacts",
        }:  # other tests add tables to Base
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
    run_command(url, "downgrade", "0001")  # also drops r0003 above it
    assert current_revision(url) == "0001"
    remaining = table_names(url)
    assert NEW_TABLES.isdisjoint(remaining) and {"activity_records", "events"} <= remaining
    run_command(url, "upgrade", "head")
    assert current_revision(url) == head_revision()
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


def test_trashed_project_frees_its_name(session: Session, clock: FakeClock) -> None:
    """The name index ignores trashed projects, but a trashed name still blocks two active projects."""
    first = add_project(session, clock, "A")
    first.deleted_at = clock()
    session.flush()
    session.add(Project(id="second", name="A", created_at=clock(), updated_at=clock()))
    session.flush()
    session.add(Project(id="third", name="A", created_at=clock(), updated_at=clock()))
    with pytest.raises(IntegrityError):
        session.flush()


def test_project_columns_default_to_empty(session: Session, clock: FakeClock) -> None:
    """A new project has no description, no annotation types, revision 0 and is not trashed."""
    project = add_project(session, clock)
    session.refresh(project)
    assert (project.description, project.annotation_types, project.store_revision, project.deleted_at) == (
        None,
        [],
        0,
        None,
    )


def test_r0010_keeps_existing_projects_and_reverts(tmp_path: Path) -> None:
    """Projects created before r0010 get the defaults; the downgrade drops trashed ones and the columns."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    run_command(url, "downgrade", "0008")
    engine = create_engine(url, poolclass=NullPool)
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO projects (id, name, created_at, updated_at) VALUES ('a', 'A', 0, 0)")
        )
    run_command(url, "upgrade", "head")
    with engine.begin() as connection:
        row = connection.execute(
            text("SELECT description, annotation_types, store_revision, deleted_at FROM projects")
        ).one()
        assert tuple(row) == (None, "[]", 0, None)
        connection.execute(text("UPDATE projects SET deleted_at = 1"))
        connection.execute(
            text("INSERT INTO projects (id, name, created_at, updated_at) VALUES ('b', 'A', 0, 0)")
        )
    run_command(url, "downgrade", "0008")
    with engine.begin() as connection:
        assert connection.execute(text("SELECT id FROM projects")).scalars().all() == ["b"]
        assert "deleted_at" not in {column["name"] for column in inspect(connection).get_columns("projects")}
    engine.dispose()


def test_r0015_marks_existing_items_for_every_use_and_reverts(tmp_path: Path) -> None:
    """Items made before r0015 are not for prediction only; the downgrade drops the column, not the items."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    run_command(url, "downgrade", "0014")
    engine = create_engine(url, poolclass=NullPool)
    with engine.begin() as connection:
        for statement in (
            "INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p', 'P', 0, 0)",
            "INSERT INTO tasks (id, project_id, name, source_kind, job_size, item_count, created_at,"
            " updated_at) VALUES ('t', 'p', 'T', 'folder', 50, 1, 0, 0)",
            "INSERT INTO items (id, task_id, kind, position, blob_hash, size_bytes, source_name, created_at,"
            f" updated_at) VALUES ('i', 't', 'image', 0, '{HASH}', 1, 'a.png', 0, 0)",
        ):
            connection.execute(text(statement))
    run_command(url, "upgrade", "head")
    with engine.connect() as connection:
        assert connection.execute(text("SELECT predict_only FROM items")).scalar_one() == 0
    run_command(url, "downgrade", "0014")
    with engine.connect() as connection:
        assert connection.execute(text("SELECT id FROM items")).scalars().all() == ["i"]
        columns = {column["name"] for column in inspect(connection).get_columns("items")}
        assert "predict_only" not in columns
    engine.dispose()


def test_r0016_backfills_the_caches_and_reverts(tmp_path: Path) -> None:
    """A project without a canvas is empty, others wait to be computed; task bytes count each blob once."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    run_command(url, "downgrade", "0015")
    engine = create_engine(url, poolclass=NullPool)
    with engine.begin() as connection:
        for statement in (
            "INSERT INTO projects (id, name, created_at, updated_at)"
            " VALUES ('bare', 'B', 0, 0), ('drawn', 'D', 0, 0)",
            "INSERT INTO pipeline_versions (id, project_id, number, document, content_hash, created_at)"
            " VALUES ('v', 'drawn', 1, '{}', 'h', 0)",
            "INSERT INTO tasks (id, project_id, name, source_kind, job_size, item_count, created_at,"
            " updated_at) VALUES ('t', 'bare', 'T', 'folder', 50, 3, 0, 0),"
            " ('e', 'bare', 'E', 'folder', 50, 0, 0, 0)",
            *(
                "INSERT INTO items (id, task_id, kind, position, blob_hash, size_bytes, source_name,"
                f" created_at, updated_at) VALUES ('{name}', 't', 'image', {position}, '{digest}', {size},"
                " 'a.png', 0, 0)"
                for name, position, digest, size in (
                    ("i0", 0, HASH, 10),
                    ("i1", 1, HASH, 10),
                    ("i2", 2, "b" * 64, 5),
                )
            ),
        ):
            connection.execute(text(statement))
    run_command(url, "upgrade", "head")
    with engine.connect() as connection:
        states = connection.execute(
            text("SELECT project_id, pipeline_word, running_blocks, trash_bytes FROM project_states")
        )
        assert sorted(states) == [("bare", "empty", 0, None), ("drawn", None, 0, None)]
        assert dict(connection.execute(text("SELECT id, blob_bytes FROM tasks")).tuples().all()) == {
            "t": 15,
            "e": 0,
        }
    run_command(url, "downgrade", "0015")
    with engine.connect() as connection:
        assert "project_states" not in table_names(url)
        assert "blob_bytes" not in {column["name"] for column in inspect(connection).get_columns("tasks")}
        indexes = {index["name"] for index in inspect(connection).get_indexes("activity_records")}
        assert indexes == {"ix_activity_records_queue_status_priority_position"}
        assert connection.execute(text("SELECT count(*) FROM items")).scalar_one() == 3
    engine.dispose()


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


def test_new_tables_are_all_found() -> None:
    """The drift check covers every table of the module, so a new one cannot be missed."""
    assert {
        "projects",
        "project_states",
        "project_classes",
        "tasks",
        "videos",
        "jobs",
        "items",
        "item_groups",
        "item_group_members",
    } == NEW_TABLES


@pytest.mark.parametrize(
    "statement",
    [
        "UPDATE jobs SET stage = 'done'",
        "UPDATE jobs SET state = 'paused'",
        "UPDATE jobs SET item_count = 0",
        "UPDATE jobs SET sequence = (SELECT MAX(sequence) FROM jobs) WHERE sequence = 0",
        "UPDATE items SET kind = 'audio'",
        "UPDATE items SET position = -1 WHERE position = 0",
        "UPDATE tasks SET source_kind = 'ftp'",
        "UPDATE tasks SET job_size = 0",
    ],
)
def test_database_rejects_invalid_rows(tmp_path: Path, statement: str) -> None:
    """CHECK constraints and the unique job sequence hold even when Python validation is bypassed."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    engine = create_engine(url, poolclass=NullPool)
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p', 'P', 0, 0)")
        )
        connection.execute(
            text(
                "INSERT INTO tasks (id, project_id, name, source_kind, job_size, item_count, created_at,"
                " updated_at) VALUES ('t', 'p', 'T', 'folder', 50, 2, 0, 0)"
            )
        )
        for number in range(2):
            connection.execute(
                text(
                    "INSERT INTO jobs (id, task_id, sequence, start_position, item_count, stage, state,"
                    " comments, created_at, updated_at)"
                    f" VALUES ('j{number}', 't', {number}, {number}, 1, 'annotation', 'new', '[]', 0, 0)"
                )
            )
            connection.execute(
                text(
                    "INSERT INTO items (id, task_id, kind, position, blob_hash, size_bytes, source_name,"
                    " created_at, updated_at)"
                    f" VALUES ('i{number}', 't', 'image', {number}, 'h', 1, 'x', 0, 0)"
                )
            )
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text(statement))
    engine.dispose()
