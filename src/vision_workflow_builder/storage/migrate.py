"""Programmatic Alembic migrations with a pre-migration backup and a newer-database guard."""

import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from alembic.script import ScriptDirectory
from alembic.util.exc import CommandError
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

SCRIPT_LOCATION = Path(__file__).parent / "migrations_versions"


class DatabaseTooNewError(RuntimeError):
    """Raised when the database was migrated by a newer version of the application."""


@dataclass(frozen=True)
class MigrationResult:
    """Outcome of ``upgrade``."""

    from_revision: str | None
    to_revision: str | None
    backup_path: Path | None


def build_config() -> Config:
    """Build an Alembic configuration without an ini file.

    Returns:
        A config pointing at the bundled revision scripts.
    """
    config = Config()
    config.set_main_option("script_location", str(SCRIPT_LOCATION))
    config.set_main_option("version_locations", str(SCRIPT_LOCATION / "versions"))
    config.set_main_option("path_separator", "os")
    return config


def head_revision() -> str | None:
    """Return the newest revision known to this version of the code.

    Returns:
        The head revision id.
    """
    return ScriptDirectory.from_config(build_config()).get_current_head()


def database_file(db_url: str) -> Path:
    """Extract the file path of a SQLite URL.

    Args:
        db_url: SQLAlchemy URL.

    Returns:
        The database file path.

    Raises:
        ValueError: If the URL is not a file-based SQLite database.
    """
    url = make_url(db_url)
    if url.get_backend_name() != "sqlite" or not url.database:
        raise ValueError("only file-based SQLite databases are supported")
    return Path(url.database)


def current_revision(db_url: str) -> str | None:
    """Read the revision a database is at.

    Args:
        db_url: SQLAlchemy URL of the database.

    Returns:
        The revision id, or ``None`` for an empty or unversioned database.
    """
    engine = create_engine(db_url, poolclass=NullPool)
    try:
        with engine.connect() as connection:
            return MigrationContext.configure(connection).get_current_revision()
    finally:
        engine.dispose()


def ensure_not_newer(revision: str | None) -> None:
    """Refuse a database whose revision this code does not know.

    Args:
        revision: Current revision of the database.

    Raises:
        DatabaseTooNewError: If the revision is unknown to this version.
    """
    if revision is None:
        return
    try:
        known = ScriptDirectory.from_config(build_config()).get_revision(revision)
    except CommandError:
        known = None
    if known is None:
        raise DatabaseTooNewError(
            f"the database is at revision {revision!r}, which this version does not know; "
            "update Vision Workflow Builder before opening this workspace"
        )


def backup_database(db_file: Path, revision: str | None) -> Path:
    """Copy a database file with the SQLite backup API (safe in WAL mode).

    Args:
        db_file: Database to back up.
        revision: Revision the database is at, used in the file name.

    Returns:
        Path of the backup file, next to the database.
    """
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%fZ")
    target = db_file.with_name(f"{db_file.name}.bak-{revision or 'none'}-{stamp}")
    source = sqlite3.connect(db_file)
    destination = sqlite3.connect(target)
    try:
        source.backup(destination)
    finally:
        destination.close()
        source.close()
    return target


def upgrade(db_url: str) -> MigrationResult:
    """Migrate a database to the latest revision.

    Args:
        db_url: SQLAlchemy URL of a SQLite database; it is created if missing.

    Returns:
        The revisions before and after, and the backup path when a backup was made.

    Raises:
        DatabaseTooNewError: If the database is newer than this code.
    """
    db_file = database_file(db_url)
    db_file.parent.mkdir(parents=True, exist_ok=True)
    existed = db_file.exists() and db_file.stat().st_size > 0
    before = current_revision(db_url) if existed else None
    ensure_not_newer(before)
    head = head_revision()
    if before == head and existed:
        return MigrationResult(before, head, None)
    backup = backup_database(db_file, before) if existed else None
    engine = create_engine(db_url, poolclass=NullPool)
    try:
        with engine.connect() as connection:
            config = build_config()
            config.attributes["connection"] = connection
            command.upgrade(config, "head")
            connection.commit()
    finally:
        engine.dispose()
    return MigrationResult(before, head, backup)
