"""Tests for vision_workflow_builder.web.database."""

from pathlib import Path

from sqlalchemy import text

from vision_workflow_builder.storage.engine import create_session_factory, create_workspace_engine, sqlite_url
from vision_workflow_builder.storage.migrate import upgrade
from vision_workflow_builder.storage.writer import WriterQueue
from vision_workflow_builder.web.database import WorkspaceDatabase


def test_write_then_read(tmp_path: Path) -> None:
    """A write waits for its commit and a later read sees it."""
    path = tmp_path / "db.sqlite"
    upgrade(sqlite_url(path))
    engine = create_workspace_engine(path)
    factory = create_session_factory(engine)
    writer = WriterQueue(factory)
    writer.start()
    try:
        database = WorkspaceDatabase(factory, writer)
        database.write(lambda session: session.execute(text("create table t (v integer)")))
        database.write(lambda session: session.execute(text("insert into t values (7)")))
        assert database.read(lambda session: session.execute(text("select v from t")).scalar_one()) == 7
    finally:
        writer.shutdown()
        engine.dispose()
