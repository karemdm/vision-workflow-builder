"""Shared fixtures: a migrated workspace database session and a controllable clock."""

from collections.abc import Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy.orm import Session

from vision_workflow_builder.storage.engine import (
    create_session_factory,
    create_workspace_engine,
    sqlite_url,
)
from vision_workflow_builder.storage.migrate import upgrade


class FakeClock:
    """A clock that moves one second each time it is read, so every write gets a new timestamp."""

    def __init__(self) -> None:
        """Start at a fixed instant."""
        self.current = datetime(2030, 1, 1, tzinfo=UTC)

    def __call__(self) -> datetime:
        """Return the current fake time and advance by one second.

        Returns:
            The time before advancing.
        """
        value = self.current
        self.current += timedelta(seconds=1)
        return value


@pytest.fixture
def clock() -> FakeClock:
    """Provide a fake clock.

    Returns:
        A fresh clock.
    """
    return FakeClock()


@pytest.fixture
def session(tmp_path: Path) -> Iterator[Session]:
    """Open a session on a database created by the real migrations.

    Args:
        tmp_path: Temporary folder.

    Yields:
        The session; the engine is disposed afterwards.
    """
    db_path = tmp_path / "db.sqlite"
    upgrade(sqlite_url(db_path))
    engine = create_workspace_engine(db_path)
    with create_session_factory(engine)() as opened:
        yield opened
    engine.dispose()
