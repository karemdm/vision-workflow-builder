"""Tests for vision_workflow_builder.storage.run_tables and the r0013 migration."""

from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_project_tables import add_project, run_command, table_names

from vision_workflow_builder.pipeline.run_states import (
    BlockRunKind,
    BlockRunState,
    PipelineRunState,
    RunScope,
)
from vision_workflow_builder.storage import run_tables
from vision_workflow_builder.storage.base import Base
from vision_workflow_builder.storage.engine import sqlite_url
from vision_workflow_builder.storage.migrate import current_revision, upgrade
from vision_workflow_builder.storage.run_tables import Artifact, BlockRun, BlockRunInput, PipelineRun

RUN_TABLES = {"pipeline_runs", "block_runs", "block_run_inputs", "artifacts"}
NOW = "2026-12-27 00:00:00.000000"


def pipeline_run(project_id: str, clock: FakeClock, **changes: Any) -> PipelineRun:
    """Build a pipeline run row.

    Args:
        project_id: Owning project.
        clock: Fake clock.
        **changes: Columns to override.

    Returns:
        The row, not yet added to a session.
    """
    values: dict[str, Any] = {
        "id": "r1",
        "project_id": project_id,
        "version_number": 1,
        "scope": "all",
        "state": "running",
        "created_at": clock(),
    }
    return PipelineRun(**(values | changes))


def block_run(project_id: str, clock: FakeClock, **changes: Any) -> BlockRun:
    """Build a block run row of an Import node.

    Args:
        project_id: Owning project.
        clock: Fake clock.
        **changes: Columns to override.

    Returns:
        The row, not yet added to a session.
    """
    values: dict[str, Any] = {
        "id": "b1",
        "project_id": project_id,
        "kind": "block",
        "block_id": "n1",
        "block_type": "import_data",
        "block_version": 1,
        "state": "queued",
        "params_hash": "c" * 64,
        "created_at": clock(),
    }
    return BlockRun(**(values | changes))


def artifact(block_run_id: str, clock: FakeClock, **changes: Any) -> Artifact:
    """Build an artifact row for an input file.

    Args:
        block_run_id: Owning block run.
        clock: Fake clock.
        **changes: Columns to override.

    Returns:
        The row, not yet added to a session.
    """
    values: dict[str, Any] = {
        "id": "a1",
        "block_run_id": block_run_id,
        "role": "input",
        "location": "run",
        "path": "projects/p/runs/n1/b1/input/input.json",
        "created_at": clock(),
    }
    return Artifact(**(values | changes))


def insert(session: Session, *rows: Base) -> None:
    """Insert rows one at a time, in order (the tables declare no ORM relationships to sort by).

    Args:
        session: Session.
        *rows: Rows, parents before children.
    """
    for row in rows:
        session.add(row)
        session.flush()


def test_value_lists_mirror_the_pipeline_enums() -> None:
    """The CHECK value lists equal the enums the orchestrator uses."""
    assert set(run_tables.RUN_SCOPES) == {scope.value for scope in RunScope}
    assert set(run_tables.PIPELINE_RUN_STATES) == {state.value for state in PipelineRunState}
    assert set(run_tables.BLOCK_RUN_KINDS) == {kind.value for kind in BlockRunKind}
    assert set(run_tables.BLOCK_RUN_STATES) == {state.value for state in BlockRunState}


def test_migration_reverts_with_data_and_applies_again(tmp_path: Path) -> None:
    """r0013 drops the run tables with their rows on downgrade to r0012 and creates them again."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    engine = create_engine(url, poolclass=NullPool)
    statements = [
        "INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p', 'P', :now, :now)",
        "INSERT INTO pipeline_runs (id, project_id, version_number, scope, plan, state, created_at)"
        " VALUES ('r', 'p', 1, 'all', '[]', 'running', :now)",
        "INSERT INTO block_runs (id, project_id, pipeline_run_id, kind, block_id, block_type, block_version,"
        " state, adopted, params_hash, fingerprint_parts, outputs, bytes_input, bytes_output, bytes_tmp,"
        " created_at) VALUES ('b', 'p', 'r', 'block', 'n1', 'import_data', 1, 'queued', 0, 'h', '{}', '{}',"
        " 0, 0, 0, :now)",
        "INSERT INTO block_run_inputs (block_run_id, port, upstream_block_run_id) VALUES ('b', 'items', 'b')",
        "INSERT INTO artifacts (id, block_run_id, role, location, path, bytes, created_at)"
        " VALUES ('a', 'b', 'input', 'run', 'x', 2, :now)",
    ]
    with engine.begin() as connection:
        for statement in statements:
            connection.execute(text(statement), {"now": NOW})
    engine.dispose()
    run_command(url, "downgrade", "0012")
    assert current_revision(url) == "0012" and RUN_TABLES.isdisjoint(table_names(url))
    assert {"projects", "pipeline_versions"} <= table_names(url)
    run_command(url, "upgrade", "head")
    assert table_names(url) >= RUN_TABLES


def test_stop_flag_migration_keeps_the_runs(tmp_path: Path) -> None:
    """r0014 drops ``stop_requested_at`` on downgrade to r0013, keeping the row, and adds it back."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    engine = create_engine(url, poolclass=NullPool)
    with engine.begin() as connection:
        connection.execute(
            text("INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p', 'P', :now, :now)"),
            {"now": NOW},
        )
        connection.execute(
            text(
                "INSERT INTO pipeline_runs (id, project_id, version_number, scope, plan, state, created_at,"
                " stop_requested_at) VALUES ('r', 'p', 1, 'all', '[]', 'running', :now, :now)"
            ),
            {"now": NOW},
        )
    run_command(url, "downgrade", "0013")
    columns = {column["name"] for column in inspect(engine).get_columns("pipeline_runs")}
    assert "stop_requested_at" not in columns
    run_command(url, "upgrade", "head")
    with engine.connect() as connection:
        row = connection.execute(text("SELECT id, stop_requested_at FROM pipeline_runs")).one()
    assert tuple(row) == ("r", None)
    engine.dispose()


def test_indexes_of_the_runs_list_the_hook_and_reconcile(session: Session) -> None:
    """The contract's indexes exist on block_runs, plus the listing index of pipeline runs."""
    inspector = inspect(session.get_bind())
    indexed = {tuple(index["column_names"]) for index in inspector.get_indexes("block_runs")}
    assert {
        ("project_id", "block_id", "created_at", "id"),
        ("activity_id",),
        ("project_id", "state"),
    } <= indexed
    runs = {tuple(index["column_names"]) for index in inspector.get_indexes("pipeline_runs")}
    assert ("project_id", "created_at", "id") in runs


def test_rows_default_to_empty_values(session: Session, clock: FakeClock) -> None:
    """A new block run has no sizes, no outputs and is not adopted; an artifact has no bytes."""
    project = add_project(session, clock)
    insert(session, pipeline_run(project.id, clock), block_run(project.id, clock), artifact("b1", clock))
    stored = session.get(BlockRun, "b1")
    assert stored is not None
    assert (stored.adopted, stored.outputs, stored.fingerprint_parts, stored.error) == (False, {}, {}, None)
    assert (stored.bytes_input, stored.bytes_output, stored.bytes_tmp) == (0, 0, 0)
    assert session.get_one(PipelineRun, "r1").plan == []
    assert session.get_one(Artifact, "a1").bytes == 0


def test_deleting_a_project_deletes_its_runs(session: Session, clock: FakeClock) -> None:
    """Every run table empties with its project (cascade)."""
    project = add_project(session, clock)
    insert(
        session,
        pipeline_run(project.id, clock),
        block_run(project.id, clock, pipeline_run_id="r1"),
        artifact("b1", clock),
        BlockRunInput(block_run_id="b1", port="items"),
    )
    session.delete(project)
    session.flush()
    counts = [session.query(model).count() for model in (PipelineRun, BlockRun, BlockRunInput, Artifact)]
    assert counts == [0, 0, 0, 0]


def test_removed_runs_unlink_without_losing_lineage(session: Session, clock: FakeClock) -> None:
    """A gone pipeline run or upstream run leaves null links; inputs keep the upstream fingerprint."""
    project = add_project(session, clock)
    insert(
        session,
        pipeline_run(project.id, clock),
        block_run(project.id, clock, id="up"),
        block_run(project.id, clock, id="down", pipeline_run_id="r1"),
        BlockRunInput(
            block_run_id="down", port="items", upstream_block_run_id="up", upstream_fingerprint="f"
        ),
        artifact("up", clock),
    )
    session.execute(text("DELETE FROM pipeline_runs"))
    session.execute(text("DELETE FROM block_runs WHERE id = 'up'"))
    session.expire_all()
    assert session.get_one(BlockRun, "down").pipeline_run_id is None
    link = session.query(BlockRunInput).one()
    assert (link.upstream_block_run_id, link.upstream_fingerprint) == (None, "f")
    assert session.query(Artifact).count() == 0


@pytest.mark.parametrize(
    "changes",
    [
        {"scope": "everything"},
        {"state": "paused"},
        {"version_number": 0},
    ],
)
def test_invalid_pipeline_runs_are_refused(
    session: Session, clock: FakeClock, changes: dict[str, Any]
) -> None:
    """Scope, state and version number are checked by the database."""
    session.add(pipeline_run(add_project(session, clock).id, clock, **changes))
    with pytest.raises(IntegrityError):
        session.flush()


@pytest.mark.parametrize(
    "changes",
    [
        {"kind": "job"},
        {"state": "stale"},
        {"block_id": None},
        {"action": "export"},
        {"kind": "action", "block_id": None},
        {"block_version": 0},
        {"bytes_tmp": -1},
    ],
)
def test_invalid_block_runs_are_refused(session: Session, clock: FakeClock, changes: dict[str, Any]) -> None:
    """Kind, state, the fields each kind needs, the version and the sizes are checked."""
    session.add(block_run(add_project(session, clock).id, clock, **changes))
    with pytest.raises(IntegrityError):
        session.flush()


def test_actions_may_have_no_block(session: Session, clock: FakeClock) -> None:
    """A project action has an action name and no block id."""
    session.add(
        block_run(add_project(session, clock).id, clock, kind="action", block_id=None, action="export")
    )
    session.flush()
    assert session.get_one(BlockRun, "b1").action == "export"


@pytest.mark.parametrize(
    "changes",
    [
        {"role": "cache"},
        {"location": "elsewhere"},
        {"bytes": -1},
        {"path": "projects/p/runs/n1/b1/input/input.json"},
    ],
)
def test_invalid_artifacts_are_refused(session: Session, clock: FakeClock, changes: dict[str, Any]) -> None:
    """Role, location and bytes are checked; a path is recorded once per block run."""
    insert(session, block_run(add_project(session, clock).id, clock), artifact("b1", clock))
    session.add(artifact("b1", clock, **({"id": "a2", "path": "other"} | changes)))
    with pytest.raises(IntegrityError):
        session.flush()


def test_an_input_link_is_recorded_once(session: Session, clock: FakeClock) -> None:
    """The same upstream run cannot be linked twice to one port."""
    project = add_project(session, clock)
    insert(session, block_run(project.id, clock, id="up"), block_run(project.id, clock, id="down"))
    for _ in range(2):
        session.add(BlockRunInput(block_run_id="down", port="items", upstream_block_run_id="up"))
    with pytest.raises(IntegrityError):
        session.flush()
