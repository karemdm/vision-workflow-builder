"""SQLite engine and session factory for a workspace database."""

import unicodedata
from pathlib import Path

from sqlalchemy import Connection, Engine, create_engine, event
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import ConnectionPoolEntry

BUSY_TIMEOUT_MS = 10_000
FOLD_FUNCTION = "vwb_fold"
"""Name of the SQL function that folds text for case- and accent-insensitive searches."""


def fold_text(value: str | None) -> str | None:
    """Fold text for case- and accent-insensitive comparison.

    Args:
        value: Text, or ``None`` (SQL ``NULL``).

    Returns:
        The text decomposed (NFKD), stripped of combining marks and case-folded; ``None`` stays ``None``.
    """
    if value is None:
        return None
    decomposed = unicodedata.normalize("NFKD", value)
    return "".join(char for char in decomposed if not unicodedata.combining(char)).casefold()


def sqlite_url(db_path: Path) -> str:
    """Build a SQLAlchemy URL for a SQLite file.

    Args:
        db_path: Path of the database file.

    Returns:
        A ``sqlite:///`` URL with an absolute, forward-slash path.
    """
    return f"sqlite:///{db_path.resolve().as_posix()}"


def configure_sqlite_connection(
    dbapi_connection: DBAPIConnection, connection_record: ConnectionPoolEntry
) -> None:
    """Apply the workspace pragmas to every new connection.

    Args:
        dbapi_connection: The raw SQLite connection.
        connection_record: Pool bookkeeping (unused).
    """
    del connection_record
    dbapi_connection.isolation_level = None  # we emit BEGIN ourselves
    dbapi_connection.create_function(FOLD_FUNCTION, 1, fold_text, deterministic=True)
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute(f"PRAGMA busy_timeout={BUSY_TIMEOUT_MS}")
        cursor.execute("PRAGMA synchronous=NORMAL")
    finally:
        cursor.close()


def begin_transaction(connection: Connection) -> None:
    """Emit an explicit ``BEGIN`` so savepoints behave correctly with the SQLite driver.

    Args:
        connection: Connection that starts a transaction.
    """
    connection.exec_driver_sql("BEGIN")


def create_workspace_engine(db_path: Path) -> Engine:
    """Create the engine of a workspace database.

    Args:
        db_path: Path of the SQLite file; parent folders are created.

    Returns:
        An engine whose connections use WAL, foreign keys, a busy timeout and ``synchronous=NORMAL``.
    """
    db_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(sqlite_url(db_path), connect_args={"check_same_thread": False})
    event.listen(engine, "connect", configure_sqlite_connection)
    event.listen(engine, "begin", begin_transaction)
    return engine


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    """Create a session factory bound to an engine.

    Args:
        engine: Engine returned by ``create_workspace_engine``.

    Returns:
        A factory of sessions that keep loaded attributes after commit.
    """
    return sessionmaker(bind=engine, expire_on_commit=False)
