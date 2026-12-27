"""Tests for vision_workflow_builder.storage.model_tables and the r0004 to r0007 migrations."""

from pathlib import Path

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.pool import NullPool
from tests.vision_workflow_builder.storage.test_project_tables import run_command, table_names

from vision_workflow_builder.storage.engine import sqlite_url
from vision_workflow_builder.storage.migrate import current_revision, upgrade

INSERT = (
    "INSERT INTO models (id, name, version, task, format, input_width, input_height, class_names,"
    " size_bytes, created_at, head) VALUES ({id}, 'M', {version}, {task}, {format}, {width}, 64, '[]',"
    " 1, 0, {head})"
)
VALID = {
    "id": "'m1'",
    "version": "'v1'",
    "task": "'detection'",
    "format": "'onnx'",
    "width": "64",
    "head": "'end_to_end'",
}


def test_migration_reverts_and_applies_again(tmp_path: Path) -> None:
    """r0004 and r0005 above it can be reverted to r0003 and applied again (schema: test_project_tables)."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    run_command(url, "downgrade", "0003")
    assert current_revision(url) == "0003" and "models" not in table_names(url)
    run_command(url, "upgrade", "head")
    assert "models" in table_names(url)


@pytest.mark.parametrize(
    "changes",
    [
        {"id": "'m2'"},  # same version as the first row
        {"id": "'m2'", "version": "'v2'", "task": "'segmentation'"},
        {"id": "'m2'", "version": "'v2'", "task": "'instance_segmentation'"},
        {"id": "'m2'", "version": "'v2'", "format": "'pt'"},
        {"id": "'m2'", "version": "'v2'", "width": "0"},
        {"id": "'m2'", "version": "'v2'", "head": "'nms'"},
    ],
)
def test_database_rejects_invalid_rows(tmp_path: Path, changes: dict[str, str]) -> None:
    """The version is unique and the task, format, head and input size are checked by the database."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    engine = create_engine(url, poolclass=NullPool)
    with engine.begin() as connection:
        connection.execute(text(INSERT.format(**VALID)))
        assert {index["name"] for index in inspect(connection).get_indexes("models")} == {
            "uq_models_version",
            "ix_models_name_id",
            "ix_models_created_at_id",
        }
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text(INSERT.format(**{**VALID, **changes})))
    engine.dispose()


def test_models_imported_before_r0005_read_as_raw(tmp_path: Path) -> None:
    """Upgrading from r0004 gives existing rows the ``raw`` head; downgrading drops the column."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    run_command(url, "downgrade", "0004")
    engine = create_engine(url, poolclass=NullPool)
    with engine.begin() as connection:
        assert "head" not in {column["name"] for column in inspect(connection).get_columns("models")}
        connection.execute(
            text(
                "INSERT INTO models (id, name, version, task, format, input_width, input_height,"
                " class_names, size_bytes, created_at) VALUES ('m', 'M', 'v', 'detection', 'onnx',"
                " 64, 64, '[]', 1, 0)"
            )
        )
    run_command(url, "upgrade", "head")
    with engine.begin() as connection:
        assert connection.execute(text("SELECT head FROM models")).scalar_one() == "raw"
    engine.dispose()


@pytest.mark.parametrize(
    ("task", "head", "previous"),
    [
        ("classification", "class_scores", "0005"),
        ("semantic_segmentation", "class_map", "0006"),
        ("zero_shot_detection", "text_queries", "0007"),
    ],
)
def test_new_tasks_are_accepted_and_their_downgrade_drops_them(
    tmp_path: Path, task: str, head: str, previous: str
) -> None:
    """At head a classifier, segmenter or zero-shot row is valid; a revision before its own deletes it."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    engine = create_engine(url, poolclass=NullPool)
    added = {**VALID, "id": "'c1'", "version": "'v2'", "task": f"'{task}'", "head": f"'{head}'"}
    with engine.begin() as connection:
        connection.execute(text(INSERT.format(**VALID)))
        connection.execute(text(INSERT.format(**added)))
    run_command(url, "downgrade", previous)
    with engine.begin() as connection:
        assert connection.execute(text("SELECT id FROM models")).scalars().all() == ["m1"]
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text(INSERT.format(**added)))
    engine.dispose()


def test_project_models_migration_reverts_and_cascades(tmp_path: Path) -> None:
    """r0012 creates the link table (key: project and model); deleting either side drops the link."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    engine = create_engine(url, poolclass=NullPool)
    link = "INSERT INTO project_models (project_id, model_id, added_at) VALUES ('p1', 'm1', 0)"
    with engine.begin() as connection:
        connection.execute(text("PRAGMA foreign_keys = ON"))
        connection.execute(
            text("INSERT INTO projects (id, name, created_at, updated_at) VALUES ('p1', 'P', 0, 0)")
        )
        connection.execute(text(INSERT.format(**VALID)))
        connection.execute(text(link))
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(text(link))
    with engine.begin() as connection:
        connection.execute(text("PRAGMA foreign_keys = ON"))
        connection.execute(text("DELETE FROM models WHERE id = 'm1'"))
        assert connection.execute(text("SELECT COUNT(*) FROM project_models")).scalar_one() == 0
    run_command(url, "downgrade", "0011")
    assert "project_models" not in table_names(url)
    run_command(url, "upgrade", "head")
    assert "project_models" in table_names(url)
    engine.dispose()
