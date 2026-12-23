import sqlite3
from pathlib import Path

import pytest
from sqlalchemy import create_engine, inspect, text

from vision_workflow_builder.storage.engine import sqlite_url
from vision_workflow_builder.storage.migrate import (
    DatabaseTooNewError,
    current_revision,
    database_file,
    head_revision,
    upgrade,
)


def test_upgrade_from_empty_creates_tables(tmp_path: Path) -> None:
    """A new database is migrated to head without a backup."""
    url = sqlite_url(tmp_path / "ws" / "db.sqlite")
    result = upgrade(url)
    assert (result.from_revision, result.to_revision, result.backup_path) == (None, head_revision(), None)
    assert current_revision(url) == head_revision() == "0002"
    engine = create_engine(url)
    assert {"activity_records", "events", "alembic_version"} <= set(inspect(engine).get_table_names())
    engine.dispose()


def test_upgrade_is_idempotent(tmp_path: Path) -> None:
    """A database at head is left alone and not backed up."""
    url = sqlite_url(tmp_path / "db.sqlite")
    upgrade(url)
    result = upgrade(url)
    assert result.backup_path is None
    assert result.from_revision == result.to_revision


def test_existing_unversioned_database_is_backed_up(tmp_path: Path) -> None:
    """A non-empty database that needs migrating is backed up first."""
    db_file = tmp_path / "db.sqlite"
    connection = sqlite3.connect(db_file)
    connection.execute("CREATE TABLE keep (x INTEGER)")
    connection.execute("INSERT INTO keep VALUES (7)")
    connection.commit()
    connection.close()
    result = upgrade(sqlite_url(db_file))
    assert result.backup_path is not None
    backup = sqlite3.connect(result.backup_path)
    assert backup.execute("SELECT x FROM keep").fetchall() == [(7,)]
    backup.close()


def test_newer_database_is_refused(tmp_path: Path) -> None:
    """A revision unknown to this code is refused and the file is untouched."""
    db_file = tmp_path / "db.sqlite"
    url = sqlite_url(db_file)
    upgrade(url)
    engine = create_engine(url)
    with engine.begin() as connection:
        connection.execute(text("UPDATE alembic_version SET version_num = '9999'"))
    engine.dispose()
    with pytest.raises(DatabaseTooNewError, match="9999"):
        upgrade(url)
    assert current_revision(url) == "9999"
    assert [path for path in tmp_path.iterdir() if ".bak-" in path.name] == []


def test_only_sqlite_files_are_supported() -> None:
    """Other URLs are rejected."""
    with pytest.raises(ValueError, match="SQLite"):
        database_file("postgresql://u@h/db")
    with pytest.raises(ValueError, match="SQLite"):
        database_file("sqlite://")
