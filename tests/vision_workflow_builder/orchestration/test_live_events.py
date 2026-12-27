"""Tests for vision_workflow_builder.orchestration.live_events: payloads and publish on commit only."""

from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy.orm import Session, sessionmaker
from tests.vision_workflow_builder.conftest import FakeClock
from tests.vision_workflow_builder.storage.test_pipeline_tables import version
from tests.vision_workflow_builder.storage.test_project_tables import add_project
from tests.vision_workflow_builder.storage.test_run_tables import block_run, pipeline_run

from vision_workflow_builder.orchestration.live_events import (
    RunEventRecorder,
    block_run_payload,
    running_update,
)
from vision_workflow_builder.storage.engine import create_session_factory, create_workspace_engine, sqlite_url
from vision_workflow_builder.storage.migrate import upgrade
from vision_workflow_builder.storage.run_tables import BlockRun

PROJECT = "p-P"


@dataclass
class RecordingSink:
    """An event sink that records what it is given, or fails when asked to.

    Attributes:
        events: ``(type, data)`` in publish order.
        failing: Raise on every publish.
    """

    events: list[tuple[str, dict[str, Any]]] = field(default_factory=list)
    failing: bool = False

    def publish(self, event_type: str, data: dict[str, Any]) -> None:
        """Record an event.

        Args:
            event_type: Event type.
            data: Payload.

        Raises:
            RuntimeError: When ``failing``.
        """
        if self.failing:
            raise RuntimeError("sink is down")
        self.events.append((event_type, data))


@pytest.fixture
def factory(tmp_path: Path) -> Iterator[sessionmaker[Session]]:
    """Open a session factory on a migrated database with project ``p-P``.

    Args:
        tmp_path: Temporary folder.

    Yields:
        The factory; the engine is disposed afterwards.
    """
    path = tmp_path / "db.sqlite"
    upgrade(sqlite_url(path))
    engine = create_workspace_engine(path)
    opened = create_session_factory(engine)
    with opened() as session:
        add_project(session, FakeClock())
        session.commit()
    yield opened
    engine.dispose()


def test_committed_changes_publish_one_event_per_row(
    factory: sessionmaker[Session], clock: FakeClock
) -> None:
    """New runs, state changes and saved canvases publish on commit; action rows and other columns do not."""
    sink = RecordingSink()
    recorder = RunEventRecorder(sink)
    recorder.install(factory)
    with factory() as session:
        session.add(pipeline_run(PROJECT, clock))
        session.flush()
        session.add_all(
            [
                block_run(PROJECT, clock, id="b1", block_id="imp", pipeline_run_id="r1"),
                block_run(PROJECT, clock, id="x1", kind="action", block_id=None, action="export"),
                version(PROJECT, 1, clock),
            ]
        )
        session.flush()
        row = session.get(BlockRun, "b1")
        assert row is not None
        row.state = "failed"
        row.error = {"code": "worker_error", "message": "Worker crashed", "params": {}}
        session.commit()
        assert [event_type for event_type, _data in sink.events] == [
            "pipeline_run.updated",
            "block_run.updated",
            "pipeline.saved",
        ]
        assert sink.events[0][1] == {"project_id": PROJECT, "pipeline_run_id": "r1", "state": "running"}
        assert sink.events[1][1] == {
            "project_id": PROJECT,
            "block_id": "imp",
            "block_run_id": "b1",
            "pipeline_run_id": "r1",
            "state": "failed",
            "progress": None,
            "eta_seconds": None,
            "message": "Worker crashed",
        }
        assert sink.events[2][1] == {"project_id": PROJECT, "number": 1}
        row.outputs = {"items": {}}
        session.commit()
        assert len(sink.events) == 3
    recorder.uninstall(factory)


def test_rolled_back_or_failing_publishes_are_dropped(
    factory: sessionmaker[Session], clock: FakeClock, caplog: pytest.LogCaptureFixture
) -> None:
    """A rollback publishes nothing; a failing sink is logged; an uninstalled recorder hears nothing."""
    sink = RecordingSink()
    recorder = RunEventRecorder(sink)
    recorder.install(factory)
    with factory() as session:
        session.add(pipeline_run(PROJECT, clock))
        session.flush()
        session.rollback()
        sink.failing = True
        session.add(pipeline_run(PROJECT, clock, id="r2"))
        session.commit()
    assert sink.events == [] and "publishing pipeline_run.updated failed" in caplog.text
    recorder.uninstall(factory)
    sink.failing = False
    with factory() as session:
        session.add(pipeline_run(PROJECT, clock, id="r3", state="done"))
        session.commit()
    assert sink.events == []


def test_running_update_shows_the_activity_progress(clock: FakeClock) -> None:
    """A live run shows ``running`` with the activity's progress and message; an ended run shows nothing."""
    row = block_run(PROJECT, clock, id="b1", block_id="imp")
    update = running_update(row, {"progress": 0.25, "message": "Frames"})
    assert update == block_run_payload(row, "running", 0.25, "Frames")
    started = running_update(row, {"id": "a1", "status": "running"})
    assert started is not None and (started["progress"], started["message"]) == (None, None)
    row.state = "done"
    assert running_update(row, {"progress": 1}) is None
