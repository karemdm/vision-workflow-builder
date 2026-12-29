"""Activity store and event log backed by the workspace database.

Reads use their own short sessions; every write goes through the storage single writer
(``WriterQueue``) and waits for its commit, so a read right after a write sees it.

Columns of ``activity_records`` hold what the queue sorts and filters on. Fields that have no column
(resume level, cancel flag, result, error and worker parameters) live in the ``payload`` JSON; the
boolean ``resumable`` column tells whether the resume level is anything but ``no``.

The event log keeps a bounded history: ``prune_events`` (run at start) drops entries older than
``EVENT_MAX_AGE`` and all but the newest ``EVENT_MAX_ROWS`` (scale audit 2026-12-29, issue 355).
"""

import logging
import threading
from collections.abc import Collection
from concurrent.futures import Future
from datetime import datetime, timedelta
from typing import Any, cast

from sqlalchemy import CursorResult, delete, or_, select, update
from sqlalchemy.orm import InstrumentedAttribute, Session, sessionmaker

from vision_workflow_builder.activities.errors import ActivityError, ActivityErrorCode
from vision_workflow_builder.activities.models import (
    PRIORITY_RANKS,
    Activity,
    ActivityPriority,
    ActivityStatus,
    ResumeLevel,
)
from vision_workflow_builder.storage.pagination import DEFAULT_LIMIT, Page, paginate
from vision_workflow_builder.storage.tables import ActivityRecord, Event
from vision_workflow_builder.storage.writer import WriterClosedError, WriterQueue

LOGGER = logging.getLogger(__name__)
DEFAULT_MAX_PENDING_EVENTS = 10_000
PRIORITIES_BY_RANK: dict[int, ActivityPriority] = {
    rank: priority for priority, rank in PRIORITY_RANKS.items()
}
SORTABLE_COLUMNS: dict[str, InstrumentedAttribute[Any]] = {
    "created_at": ActivityRecord.created_at,
    "updated_at": ActivityRecord.updated_at,
    "position": ActivityRecord.position,
    "priority": ActivityRecord.priority,
}
DEFAULT_SORT = "created_at"
EVENT_MAX_AGE = timedelta(days=30)
EVENT_MAX_ROWS = 50_000


def activity_values(activity: Activity) -> dict[str, Any]:
    """Map an activity to the column values of ``activity_records``.

    Args:
        activity: Activity to store.

    Returns:
        Column name mapped to value.
    """
    return {
        "id": activity.id,
        "kind": activity.kind,
        "project_id": activity.project_id,
        "queue": activity.queue,
        "priority": activity.priority.rank,
        "position": activity.position,
        "status": str(activity.status),
        "progress": activity.progress,
        "message": activity.message,
        "after": activity.after,
        "resumable": activity.resumable is not ResumeLevel.NO,
        "payload": {
            "resume_level": str(activity.resumable),
            "cancel_requested": activity.cancel_requested,
            "result": activity.result,
            "error": activity.error,
            "params": activity.params,
        },
        "created_at": activity.created_at,
        "updated_at": activity.updated_at,
    }


def record_to_activity(record: ActivityRecord) -> Activity:
    """Build an activity from its database row.

    Args:
        record: Row of ``activity_records``.

    Returns:
        The activity.
    """
    payload = record.payload or {}
    default_level = ResumeLevel.EXACT if record.resumable else ResumeLevel.NO
    return Activity(
        id=record.id,
        kind=record.kind,
        project_id=record.project_id,
        queue=record.queue,
        priority=PRIORITIES_BY_RANK.get(record.priority, ActivityPriority.NORMAL),
        position=record.position,
        status=ActivityStatus(record.status),
        created_at=record.created_at,
        updated_at=record.updated_at,
        progress=record.progress,
        message=record.message,
        after=record.after,
        resumable=ResumeLevel(payload.get("resume_level", default_level)),
        cancel_requested=bool(payload.get("cancel_requested", False)),
        result=payload.get("result"),
        error=payload.get("error"),
        params=dict(payload.get("params") or {}),
    )


def insert_activity(session: Session, values: dict[str, Any]) -> None:
    """Insert a new activity row (runs on the writer thread).

    Args:
        session: Write session.
        values: Column values.

    Raises:
        ActivityError: With ``DUPLICATE_ID`` when the identifier is already used.
    """
    if session.get(ActivityRecord, values["id"]) is not None:
        raise ActivityError(ActivityErrorCode.DUPLICATE_ID, f"activity {values['id']} already exists")
    session.add(ActivityRecord(**values))


def update_activity(session: Session, values: dict[str, Any]) -> None:
    """Replace the values of an activity row (runs on the writer thread).

    Args:
        session: Write session.
        values: Column values, including the identifier.

    Raises:
        ActivityError: With ``NOT_FOUND`` when the row does not exist.
    """
    statement = update(ActivityRecord).where(ActivityRecord.id == values["id"]).values(**values)
    result = cast("CursorResult[Any]", session.execute(statement))
    if result.rowcount == 0:
        raise ActivityError(ActivityErrorCode.NOT_FOUND, f"activity {values['id']} does not exist")


class SqlActivityStore:
    """Activity store on the workspace database; implements ``ActivityStore``."""

    def __init__(self, session_factory: sessionmaker[Session], writer: WriterQueue) -> None:
        """Create the store.

        Args:
            session_factory: Factory of read sessions.
            writer: The single writer of the database (already started).
        """
        self._session_factory = session_factory
        self._writer = writer

    def add(self, activity: Activity) -> None:
        """Store a new activity and wait for the commit.

        Args:
            activity: Activity to store.
        """
        values = activity_values(activity)
        self._writer.submit(lambda session: insert_activity(session, values)).result()

    def get(self, activity_id: str) -> Activity:
        """Read an activity.

        Args:
            activity_id: Identifier of the activity.

        Returns:
            The stored activity.

        Raises:
            ActivityError: With ``NOT_FOUND`` when the activity does not exist.
        """
        with self._session_factory() as session:
            record = session.get(ActivityRecord, activity_id)
            if record is None:
                raise ActivityError(ActivityErrorCode.NOT_FOUND, f"activity {activity_id} does not exist")
            return record_to_activity(record)

    def update(self, activity: Activity) -> None:
        """Replace a stored activity and wait for the commit.

        Args:
            activity: New version of the activity (matched by identifier).
        """
        values = activity_values(activity)
        self._writer.submit(lambda session: update_activity(session, values)).result()

    def list_activities(
        self, *, queue: str | None = None, statuses: Collection[ActivityStatus] | None = None
    ) -> list[Activity]:
        """List activities, optionally filtered.

        Args:
            queue: Only activities of this queue when given.
            statuses: Only activities in one of these states when given.

        Returns:
            The matching activities, oldest first.
        """
        query = select(ActivityRecord)
        if queue is not None:
            query = query.where(ActivityRecord.queue == queue)
        if statuses is not None:
            query = query.where(ActivityRecord.status.in_([str(status) for status in statuses]))
        query = query.order_by(ActivityRecord.created_at, ActivityRecord.id)
        with self._session_factory() as session:
            return [record_to_activity(record) for record in session.scalars(query)]

    def page(
        self,
        *,
        statuses: Collection[ActivityStatus] | None = None,
        queue: str | None = None,
        project_id: str | None = None,
        kinds: Collection[str] | None = None,
        sort: str = DEFAULT_SORT,
        descending: bool = True,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
    ) -> Page:
        """Read one page of activities with cursor pagination.

        Args:
            statuses: Only activities in one of these states when given.
            queue: Only activities of this queue when given.
            project_id: Only activities of this project when given.
            kinds: Only activities of one of these kinds when given.
            sort: Sort key, one of ``SORTABLE_COLUMNS``.
            descending: Whether to sort in descending order.
            limit: Page size.
            cursor: Cursor of the previous page, if any.

        Returns:
            A page whose items are ``Activity`` objects.
        """
        query = select(ActivityRecord)
        if statuses:
            query = query.where(ActivityRecord.status.in_([str(status) for status in statuses]))
        if queue is not None:
            query = query.where(ActivityRecord.queue == queue)
        if project_id is not None:
            query = query.where(ActivityRecord.project_id == project_id)
        if kinds:
            query = query.where(ActivityRecord.kind.in_(list(kinds)))
        with self._session_factory() as session:
            page = paginate(
                session,
                query,
                id_column=ActivityRecord.id,
                sortable=SORTABLE_COLUMNS,
                sort=sort,
                descending=descending,
                limit=limit,
                cursor=cursor,
            )
            items = [record_to_activity(record) for record in page.items]
        return Page(items, page.next_cursor, page.total, page.total_is_estimate)


def prune_events(
    session: Session, now: datetime, max_age: timedelta = EVENT_MAX_AGE, max_rows: int = EVENT_MAX_ROWS
) -> int:
    """Delete event log entries older than ``max_age`` and all but the newest ``max_rows``.

    Args:
        session: Write session.
        now: Current time (UTC).
        max_age: Oldest entry kept.
        max_rows: Most entries kept; at least 1.

    Returns:
        The number of entries deleted.
    """
    newest_dropped = session.scalar(
        select(Event.id).order_by(Event.id.desc()).offset(max(1, max_rows)).limit(1)
    )
    condition = Event.created_at < now - max_age
    if newest_dropped is not None:
        condition = or_(condition, Event.id <= newest_dropped)
    result = cast(CursorResult[Any], session.execute(delete(Event).where(condition)))
    return int(result.rowcount or 0)


def log_write_failure(future: Future[None]) -> None:
    """Log the failure of a write nobody waits for.

    Args:
        future: Finished write.
    """
    error = future.exception()
    if error is not None:
        LOGGER.error("could not record an event", exc_info=error)


class SqlEventLog:
    """Appends entries to the ``events`` table without waiting for the commit.

    At most ``max_pending`` entries wait for the writer at any time. When the writer falls that far
    behind, new entries are dropped and counted instead of queued, so a stuck database can neither
    grow memory without limit nor block the worker reader threads that call ``append``. The first drop
    of a burst is logged as a warning, and the number dropped is logged when entries flow again. The
    activity table stays the authority; a dropped entry only loses a line of the replay history.
    """

    def __init__(self, writer: WriterQueue, max_pending: int = DEFAULT_MAX_PENDING_EVENTS) -> None:
        """Create the log.

        Args:
            writer: The single writer of the database.
            max_pending: Most entries waiting for the writer; at least 1.
        """
        self._writer = writer
        self._max_pending = max(1, max_pending)
        self._lock = threading.Lock()
        self._pending = 0
        self._dropped = 0

    @property
    def pending(self) -> int:
        """Return how many entries wait for the writer.

        Returns:
            The number of queued entries.
        """
        with self._lock:
            return self._pending

    def append(
        self, kind: str, payload: dict[str, Any], activity_id: str | None, project_id: str | None
    ) -> None:
        """Queue one event for writing, or drop it when too many entries are waiting.

        Args:
            kind: Event type, e.g. ``activity.done``.
            payload: JSON-serialisable data.
            activity_id: Activity it belongs to, if any.
            project_id: Project it belongs to, if any.
        """
        event = Event(kind=kind, payload=payload, activity_id=activity_id, project_id=project_id)
        with self._lock:
            if self._pending >= self._max_pending:
                self._dropped += 1
                if self._dropped == 1:
                    LOGGER.warning("event log is %d entries behind; dropping new entries", self._pending)
                return
            self._pending += 1
        try:
            future = self._writer.submit(lambda session: session.add(event))
        except WriterClosedError:
            LOGGER.debug("writer closed, event %s not recorded", kind)
            self._release()
            return
        future.add_done_callback(self._written)

    def _written(self, future: Future[None]) -> None:
        """Release the slot of a finished write and log its failure, if any.

        Args:
            future: Finished write.
        """
        log_write_failure(future)
        self._release()

    def _release(self) -> None:
        """Free one slot and report entries dropped meanwhile once the backlog is gone."""
        with self._lock:
            self._pending -= 1
            dropped = self._dropped if self._pending == 0 else 0
            self._dropped -= dropped
        if dropped:
            LOGGER.warning("event log caught up; %d entries were dropped while it was behind", dropped)
