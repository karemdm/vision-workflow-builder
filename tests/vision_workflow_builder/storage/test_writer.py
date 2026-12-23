import threading
from pathlib import Path

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session, sessionmaker

from vision_workflow_builder.storage.base import Base
from vision_workflow_builder.storage.engine import create_session_factory, create_workspace_engine
from vision_workflow_builder.storage.tables import Event
from vision_workflow_builder.storage.writer import WriterClosedError, WriterQueue


@pytest.fixture
def factory(tmp_path: Path) -> sessionmaker[Session]:
    """Create a session factory on a fresh database.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The factory.
    """
    engine = create_workspace_engine(tmp_path / "db.sqlite")
    Base.metadata.create_all(engine)
    return create_session_factory(engine)


def add_event(session: Session, kind: str = "k") -> int:
    """Insert an event.

    Args:
        session: Write session.
        kind: Event kind.

    Returns:
        The event id.
    """
    event = Event(kind=kind)
    session.add(event)
    session.flush()
    return event.id


def fail(session: Session) -> None:
    """Insert an event then raise.

    Args:
        session: Write session.
    """
    add_event(session, "doomed")
    raise RuntimeError("boom")


def count_events(factory: sessionmaker[Session]) -> int:
    """Count events through a read session.

    Args:
        factory: Session factory.

    Returns:
        The number of events.
    """
    with factory() as session:
        return session.scalar(select(func.count()).select_from(Event)) or 0


def test_submit_returns_result_and_commits(factory: sessionmaker[Session]) -> None:
    """A submitted callable runs on the writer thread and its result is committed."""
    writer = WriterQueue(factory)
    writer.start()
    writer.start()
    assert writer.submit(add_event).result(timeout=10) == 1
    assert count_events(factory) == 1
    writer.shutdown()
    writer.shutdown()


def test_failure_rolls_back_only_that_task(factory: sessionmaker[Session]) -> None:
    """A failing task does not affect the others in the same batch."""
    writer = WriterQueue(factory, max_batch=10)
    writer.start()
    futures = [writer.submit(add_event), writer.submit(fail), writer.submit(add_event)]
    writer.shutdown()
    assert futures[0].result() and futures[2].result()
    with pytest.raises(RuntimeError, match="boom"):
        futures[1].result()
    assert count_events(factory) == 2


def test_submit_requires_running_writer(factory: sessionmaker[Session]) -> None:
    """Submitting before start or after shutdown fails clearly."""
    writer = WriterQueue(factory)
    with pytest.raises(WriterClosedError):
        writer.submit(add_event)
    writer.start()
    writer.shutdown()
    with pytest.raises(WriterClosedError):
        writer.submit(add_event)


def test_shutdown_drains_the_queue(factory: sessionmaker[Session]) -> None:
    """Work queued before shutdown is completed."""
    writer = WriterQueue(factory, max_batch=7)
    writer.start()
    futures = [writer.submit(add_event) for _ in range(100)]
    writer.shutdown()
    assert all(future.done() for future in futures)
    assert count_events(factory) == 100


class FailingCommitSession(Session):
    """Session whose commit always fails."""

    def commit(self) -> None:
        """Fail instead of committing.

        Raises:
            OSError: Always.
        """
        raise OSError("disk full")


def test_commit_failure_propagates(factory: sessionmaker[Session]) -> None:
    """A failing commit fails every future of the batch; a zero batch size is clamped."""
    failing = sessionmaker(bind=factory.kw["bind"], class_=FailingCommitSession)
    writer = WriterQueue(failing, max_batch=0)
    writer.start()
    future = writer.submit(add_event)
    with pytest.raises(OSError, match="disk full"):
        future.result(timeout=10)
    writer.shutdown()
    assert count_events(factory) == 0


def read_until(
    stop: threading.Event, factory: sessionmaker[Session], counts: list[int], errors: list[BaseException]
) -> None:
    """Read event counts in a loop until told to stop.

    Args:
        stop: Event that ends the loop.
        factory: Session factory.
        counts: Collects the observed counts.
        errors: Collects any exception.
    """
    while not stop.is_set():
        try:
            counts.append(count_events(factory))
        except Exception as error:
            errors.append(error)


def test_reads_proceed_while_writer_writes(factory: sessionmaker[Session]) -> None:
    """Readers never block or fail while the writer commits."""
    writer = WriterQueue(factory, max_batch=5)
    writer.start()
    stop = threading.Event()
    errors: list[BaseException] = []
    counts: list[int] = []

    readers = [threading.Thread(target=read_until, args=(stop, factory, counts, errors)) for _ in range(3)]
    for reader in readers:
        reader.start()
    futures = [writer.submit(add_event) for _ in range(300)]
    for future in futures:
        future.result(timeout=30)
    stop.set()
    for reader in readers:
        reader.join()
    writer.shutdown()
    assert errors == []
    assert counts
    assert max(counts) <= 300
    assert count_events(factory) == 300
