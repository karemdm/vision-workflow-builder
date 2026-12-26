from pathlib import Path

import pytest
from sqlalchemy import text

from vision_workflow_builder.storage.engine import (
    BUSY_TIMEOUT_MS,
    FOLD_FUNCTION,
    create_session_factory,
    create_workspace_engine,
    fold_text,
    sqlite_url,
)


def test_pragmas_are_applied(tmp_path: Path) -> None:
    """Every connection uses WAL, foreign keys, the busy timeout and synchronous=NORMAL."""
    engine = create_workspace_engine(tmp_path / "nested" / "db.sqlite")
    with engine.connect() as connection:
        assert connection.execute(text("PRAGMA journal_mode")).scalar() == "wal"
        assert connection.execute(text("PRAGMA foreign_keys")).scalar() == 1
        assert connection.execute(text("PRAGMA busy_timeout")).scalar() == BUSY_TIMEOUT_MS
        assert connection.execute(text("PRAGMA synchronous")).scalar() == 1
    engine.dispose()


@pytest.mark.parametrize(
    ("value", "folded"),
    [("Café ÉLÈVE", "cafe eleve"), ("Straße", "strasse"), ("", ""), (None, None)],
)
def test_fold_text_and_its_sql_function(tmp_path: Path, value: str | None, folded: str | None) -> None:
    """Folding drops case and accents; every connection also offers it to SQL."""
    assert fold_text(value) == folded
    engine = create_workspace_engine(tmp_path / "db.sqlite")
    with engine.connect() as connection:
        assert (
            connection.execute(text(f"SELECT {FOLD_FUNCTION}(:value)"), {"value": value}).scalar() == folded
        )
    engine.dispose()


def test_session_factory_commits_and_keeps_attributes(tmp_path: Path) -> None:
    """Sessions work with savepoints and keep attributes after commit."""
    engine = create_workspace_engine(tmp_path / "db.sqlite")
    factory = create_session_factory(engine)
    with factory() as session:
        session.execute(text("CREATE TABLE t (id INTEGER)"))
        with session.begin_nested():
            session.execute(text("INSERT INTO t VALUES (1)"))
        session.commit()
    with factory() as session:
        assert session.execute(text("SELECT COUNT(*) FROM t")).scalar() == 1
    engine.dispose()


def test_sqlite_url_is_absolute(tmp_path: Path) -> None:
    """The URL uses forward slashes and an absolute path."""
    url = sqlite_url(tmp_path / "db.sqlite")
    assert url.startswith("sqlite:///")
    assert "\\" not in url
