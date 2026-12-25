"""Tests for vision_workflow_builder.storage.model_tables and the r0004 migration."""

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
    " size_bytes, created_at) VALUES ({id}, 'M', {version}, {task}, {format}, {width}, 64, '[]', 1, 0)"
)
VALID = {"id": "'m1'", "version": "'v1'", "task": "'detection'", "format": "'onnx'", "width": "64"}


def test_migration_reverts_and_applies_again(tmp_path: Path) -> None:
    """r0004 can be reverted to r0003 and applied again (its schema is compared in test_project_tables)."""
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
        {"id": "'m2'", "version": "'v2'", "format": "'pt'"},
        {"id": "'m2'", "version": "'v2'", "width": "0"},
    ],
)
def test_database_rejects_invalid_rows(tmp_path: Path, changes: dict[str, str]) -> None:
    """The version is unique and the task, format and input size are checked by the database."""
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
