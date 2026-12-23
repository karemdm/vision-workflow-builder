"""Activity store and event log backed by the workspace database.

Reads use their own short sessions; every write goes through the storage single writer
(``WriterQueue``) and waits for its commit, so a read right after a write sees it.

Columns of ``activity_records`` hold what the queue sorts and filters on. Fields that have no column
(resume level, cancel flag, result, error and worker parameters) live in the ``payload`` JSON; the
boolean ``resumable`` column tells whether the resume level is anything but ``no``.
"""

import logging
from collections.abc import Collection
from concurrent.futures import Future
from typing import Any, cast

from sqlalchemy import CursorResult, select, update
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


def log_write_failure(future: Future[None]) -> None:
    """Log the failure of a write nobody waits for.

    Args:
        future: Finished write.
    """
    error = future.exception()
    if error is not None:
        LOGGER.error("could not record an event", exc_info=error)


class SqlEventLog:
    """Appends entries to the ``events`` table without waiting for the commit."""

    def __init__(self, writer: WriterQueue) -> None:
        """Create the log.

        Args:
            writer: The single writer of the database.
        """
        self._writer = writer

    def append(
        self, kind: str, payload: dict[str, Any], activity_id: str | None, project_id: str | None
    ) -> None:
        """Queue one event for writing.

        Args:
            kind: Event type, e.g. ``activity.done``.
            payload: JSON-serialisable data.
            activity_id: Activity it belongs to, if any.
            project_id: Project it belongs to, if any.
        """
        event = Event(kind=kind, payload=payload, activity_id=activity_id, project_id=project_id)
        try:
            future = self._writer.submit(lambda session: session.add(event))
        except WriterClosedError:
            LOGGER.debug("writer closed, event %s not recorded", kind)
            return
        future.add_done_callback(log_write_failure)
