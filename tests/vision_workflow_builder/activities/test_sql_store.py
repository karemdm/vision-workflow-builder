"""Tests for vision_workflow_builder.activities.sql_store."""

import logging
from collections.abc import Callable, Iterator
from concurrent.futures import Future
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session, sessionmaker

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.models import (
    Activity,
    ActivityPriority,
    ActivityStatus,
    ResumeLevel,
    utc_now,
)
from vision_workflow_builder.activities.queues import ActivityNeeds
from vision_workflow_builder.activities.scheduler import Scheduler
from vision_workflow_builder.activities.sql_store import (
    SqlActivityStore,
    SqlEventLog,
    activity_values,
    log_write_failure,
    prune_events,
    record_to_activity,
)
from vision_workflow_builder.storage import migrate
from vision_workflow_builder.storage.engine import create_session_factory, create_workspace_engine, sqlite_url
from vision_workflow_builder.storage.pagination import InvalidCursorError
from vision_workflow_builder.storage.tables import ActivityRecord, Event
from vision_workflow_builder.storage.writer import WriterQueue


@pytest.fixture
def database(tmp_path: Path) -> Iterator[tuple[sessionmaker[Session], WriterQueue]]:
    """Create a migrated database with a running writer.

    Args:
        tmp_path: Temporary folder.

    Yields:
        The session factory and the writer.
    """
    db_path = tmp_path / "workspace.db"
    migrate.upgrade(sqlite_url(db_path))
    engine = create_workspace_engine(db_path)
    factory = create_session_factory(engine)
    writer = WriterQueue(factory)
    writer.start()
    yield factory, writer
    writer.shutdown()
    engine.dispose()


@pytest.fixture
def store(database: tuple[sessionmaker[Session], WriterQueue]) -> SqlActivityStore:
    """Create the store on the test database.

    Args:
        database: Session factory and writer.

    Returns:
        The store.
    """
    return SqlActivityStore(*database)


# One fixed base time: a clock read per activity lets a slow runner reorder activities set a second apart
# (issue 249).
BASE_TIME = utc_now()


def make_activity(identifier: str, offset: int = 0, **changes: object) -> Activity:
    """Build an activity.

    Args:
        identifier: Identifier.
        offset: Seconds added to the creation time.
        **changes: Field values to set.

    Returns:
        The activity.
    """
    created = BASE_TIME + timedelta(seconds=offset)
    activity = Activity(
        identifier,
        "debug.sleep",
        None,
        "light",
        ActivityPriority.NORMAL,
        offset,
        ActivityStatus.WAITING,
        created,
        created,
    )
    for name, value in changes.items():
        setattr(activity, name, value)
    return activity


def test_round_trip_keeps_every_field(store: SqlActivityStore) -> None:
    """Fields without a column survive through the payload."""
    activity = make_activity(
        "a1",
        project_id="p1",
        priority=ActivityPriority.INTERACTIVE,
        resumable=ResumeLevel.EPOCH,
        cancel_requested=True,
        result={"x": 1},
        error={"message": "m"},
        params={"steps": 3},
        after="a0",
    )
    store.add(activity)
    assert store.get("a1") == activity


def test_values_and_record_mapping() -> None:
    """The resumable column is true for any level but ``no``; a missing level is derived from it."""
    values = activity_values(make_activity("a1", resumable=ResumeLevel.EXACT))
    assert values["resumable"] is True and values["priority"] == ActivityPriority.NORMAL.rank
    values["payload"] = {}
    restored = record_to_activity(ActivityRecord(**values))
    assert restored.resumable is ResumeLevel.EXACT and restored.params == {} and not restored.cancel_requested


def test_duplicate_and_missing_are_refused(store: SqlActivityStore) -> None:
    """Adding an existing id, reading or updating a missing one raise coded errors."""
    store.add(make_activity("a1"))
    with pytest.raises(ActivityError) as duplicate:
        store.add(make_activity("a1"))
    assert duplicate.value.code is ActivityErrorCode.DUPLICATE_ID
    with pytest.raises(ActivityError) as missing:
        store.get("zz")
    assert missing.value.code is ActivityErrorCode.NOT_FOUND
    with pytest.raises(ActivityError) as not_updated:
        store.update(make_activity("zz"))
    assert not_updated.value.code is ActivityErrorCode.NOT_FOUND


def test_update_and_filters(store: SqlActivityStore) -> None:
    """Updates are stored; lists filter by queue and status, oldest first."""
    store.add(make_activity("b", 1))
    store.add(make_activity("a", 0))
    store.add(make_activity("c", 2, queue="cpu"))
    changed = store.get("b")
    changed.status = ActivityStatus.RUNNING
    changed.progress = 0.5
    store.update(changed)
    assert store.get("b").progress == 0.5
    assert [item.id for item in store.list_activities()] == ["a", "b", "c"]
    assert [item.id for item in store.list_activities(queue="light")] == ["a", "b"]
    assert [item.id for item in store.list_activities(statuses=(ActivityStatus.RUNNING,))] == ["b"]


def test_page_filters_sorts_and_follows_cursor(store: SqlActivityStore) -> None:
    """Pages follow the cursor and honour status, queue and project filters."""
    for number in range(5):
        kind = "other.kind" if number == 3 else "debug.sleep"
        store.add(make_activity(f"a{number}", number, project_id="p" if number % 2 else None, kind=kind))
    first = store.page(limit=2)
    assert [item.id for item in first.items] == ["a4", "a3"] and first.total == 5
    second = store.page(limit=2, cursor=first.next_cursor)
    assert [item.id for item in second.items] == ["a2", "a1"]
    ascending = store.page(sort="position", descending=False, project_id="p")
    assert [item.id for item in ascending.items] == ["a1", "a3"] and ascending.next_cursor is None
    only_other = store.page(kinds=["other.kind"])
    assert [item.id for item in only_other.items] == ["a3"] and only_other.total == 1
    assert store.page(kinds=["other.kind", "debug.sleep"]).total == 5 and store.page(kinds=[]).total == 5
    assert store.page(statuses=[ActivityStatus.DONE]).total == 0
    assert store.page(queue="cpu").total == 0
    with pytest.raises(InvalidCursorError):
        store.page(sort="updated_at", cursor=first.next_cursor)


def test_scheduler_runs_on_the_sql_store(store: SqlActivityStore) -> None:
    """The scheduler works unchanged against the SQL store."""
    scheduler = Scheduler(store)
    first = scheduler.submit("debug.sleep", ActivityNeeds.COMPUTE, params={"a": 1})
    second = scheduler.submit("debug.sleep", ActivityNeeds.COMPUTE, after=first.id)
    assert [item.id for item in scheduler.next_runnable()] == [first.id]
    scheduler.start(first.id)
    scheduler.fail(first.id, {"message": "boom"})
    assert scheduler.get(second.id).status is ActivityStatus.CANCELLED
    assert scheduler.get(first.id).params == {"a": 1}


def test_event_log_appends_rows(database: tuple[sessionmaker[Session], WriterQueue]) -> None:
    """Events are written by the writer; after shutdown they are dropped quietly."""
    factory, writer = database
    log = SqlEventLog(writer)
    log.append("activity.done", {"id": "a1"}, "a1", "p1")
    writer.submit(lambda session: None).result()
    with factory() as session:
        rows = list(session.scalars(select(Event)))
    assert [(row.kind, row.activity_id, row.project_id, row.payload) for row in rows] == [
        ("activity.done", "a1", "p1", {"id": "a1"})
    ]
    writer.shutdown()
    log.append("activity.done", {}, None, None)
    assert log.pending == 0


def test_failed_event_write_is_logged(caplog: pytest.LogCaptureFixture) -> None:
    """A write nobody waits for logs its failure."""
    future: Future[None] = Future()
    future.set_exception(RuntimeError("disk full"))
    log_write_failure(future)
    assert "could not record an event" in caplog.text
    ok: Future[None] = Future()
    ok.set_result(None)
    log_write_failure(ok)


class StalledWriter:
    """Writer double whose writes finish only when the test says so."""

    def __init__(self) -> None:
        """Start with nothing queued."""
        self.futures: list[Future[None]] = []

    def submit(self, function: Callable[[Session], None]) -> Future[None]:
        """Queue a write that stays unfinished.

        Args:
            function: Ignored write callable.

        Returns:
            The unfinished future.
        """
        future: Future[None] = Future()
        self.futures.append(future)
        return future

    def finish_all(self) -> None:
        """Finish every queued write."""
        for future in self.futures:
            future.set_result(None)


def test_event_log_drops_entries_when_the_writer_is_far_behind(caplog: pytest.LogCaptureFixture) -> None:
    """A full backlog drops new entries without blocking, then accepts entries again once it caught up."""
    writer = StalledWriter()
    log = SqlEventLog(writer, max_pending=2)  # type: ignore[arg-type]
    with caplog.at_level(logging.WARNING):
        for number in range(5):
            log.append("activity.log", {"n": number}, "a1", None)
        assert log.pending == 2 and len(writer.futures) == 2
        assert caplog.text.count("dropping new entries") == 1
        writer.finish_all()
    assert log.pending == 0 and "3 entries were dropped" in caplog.text
    log.append("activity.log", {}, "a1", None)
    assert log.pending == 1 and len(writer.futures) == 3


@pytest.mark.parametrize(
    ("max_rows", "kept"),
    [(10, ["new-1", "new-2"]), (1, ["new-2"])],
)
def test_prune_events_drops_old_entries_and_keeps_the_newest(
    session: Session, max_rows: int, kept: list[str]
) -> None:
    """Entries older than the age limit go, and beyond the row limit only the newest stay."""
    now = datetime(2030, 3, 1, tzinfo=UTC)
    for kind, age in (
        ("old", timedelta(days=40)),
        ("new-1", timedelta(days=2)),
        ("new-2", timedelta(days=1)),
    ):
        session.add(Event(kind=kind, payload={}, created_at=now - age))
        session.flush()
    deleted = prune_events(session, now, max_rows=max_rows)
    assert deleted == 3 - len(kept)
    assert list(session.scalars(select(Event.kind).order_by(Event.id))) == kept
