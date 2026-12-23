from pathlib import Path

import pytest
from sqlalchemy import inspect, select
from sqlalchemy.orm import Session

from vision_workflow_builder.storage.base import Base
from vision_workflow_builder.storage.engine import create_session_factory, create_workspace_engine
from vision_workflow_builder.storage.tables import ActivityRecord, Event


@pytest.fixture
def session(tmp_path: Path) -> Session:
    """Open a session on a fresh workspace database.

    Args:
        tmp_path: Temporary folder.

    Returns:
        A session with all tables created.
    """
    engine = create_workspace_engine(tmp_path / "db.sqlite")
    Base.metadata.create_all(engine)
    return create_session_factory(engine)()


def test_activity_record_defaults_and_index(session: Session) -> None:
    """Activity records get defaults and the queue index exists."""
    session.add(ActivityRecord(id="a1", kind="train", queue="gpu", status="queued"))
    session.commit()
    row = session.get(ActivityRecord, "a1")
    assert row is not None
    assert (row.priority, row.position, row.progress, row.resumable, row.payload) == (0, 0, 0.0, False, {})
    names = {index["name"] for index in inspect(session.get_bind()).get_indexes("activity_records")}
    assert "ix_activity_records_queue_status_priority_position" in names


def test_event_ids_are_monotonic_and_never_reused(session: Session) -> None:
    """Deleting the last event does not let its id be reused."""
    first = Event(kind="x", payload={"a": 1})
    session.add(first)
    session.commit()
    session.delete(first)
    session.commit()
    second = Event(kind="y", activity_id="a1")
    session.add(second)
    session.commit()
    assert second.id > first.id
    assert session.scalars(select(Event.kind)).all() == ["y"]
