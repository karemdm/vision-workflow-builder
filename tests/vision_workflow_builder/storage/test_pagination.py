import base64
import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from vision_workflow_builder.storage.base import Base
from vision_workflow_builder.storage.engine import create_session_factory, create_workspace_engine
from vision_workflow_builder.storage.pagination import (
    InvalidCursorError,
    InvalidPageRequestError,
    decode_cursor,
    decode_value,
    encode_cursor,
    encode_value,
    paginate,
)
from vision_workflow_builder.storage.tables import ActivityRecord

SORTABLE = {
    "id": ActivityRecord.id,
    "priority": ActivityRecord.priority,
    "created_at": ActivityRecord.created_at,
}
BASE_TIME = datetime(2026, 1, 1, tzinfo=UTC)


@pytest.fixture
def session(tmp_path: Path) -> Session:
    """Create a session over 1,000 activity records with many priority ties.

    Args:
        tmp_path: Temporary folder.

    Returns:
        The populated session.
    """
    engine = create_workspace_engine(tmp_path / "db.sqlite")
    Base.metadata.create_all(engine)
    session = create_session_factory(engine)()
    session.add_all(
        ActivityRecord(
            id=f"a{index:04d}",
            kind="k",
            queue="q",
            status="queued",
            priority=index % 7,
            created_at=BASE_TIME + timedelta(seconds=index % 50),
        )
        for index in range(1000)
    )
    session.commit()
    return session


def walk(session: Session, sort: str, descending: bool, limit: int = 100) -> list[str]:
    """Collect every id by following cursors.

    Args:
        session: Read session.
        sort: Sort key.
        descending: Direction.
        limit: Page size.

    Returns:
        Ids in the order served.
    """
    ids: list[str] = []
    cursor = None
    while True:
        page = paginate(
            session,
            select(ActivityRecord),
            id_column=ActivityRecord.id,
            sortable=SORTABLE,
            sort=sort,
            descending=descending,
            limit=limit,
            cursor=cursor,
        )
        ids.extend(item.id for item in page.items)
        cursor = page.next_cursor
        if cursor is None:
            return ids


@pytest.mark.parametrize("sort", ["id", "priority", "created_at"])
@pytest.mark.parametrize("descending", [False, True])
def test_walk_1000_rows_without_gaps_or_duplicates(session: Session, sort: str, descending: bool) -> None:
    """Following cursors visits every row once, in a stable order."""
    ids = walk(session, sort, descending, limit=73)
    assert len(ids) == 1000
    assert len(set(ids)) == 1000
    rows = {row.id: row for row in session.scalars(select(ActivityRecord))}
    keys = [(getattr(rows[i], sort), i) for i in ids]
    assert keys == sorted(keys, reverse=descending)


def test_page_shape_and_total(session: Session) -> None:
    """The response has the documented shape."""
    page = paginate(
        session, select(ActivityRecord), id_column=ActivityRecord.id, sortable=SORTABLE, sort="id", limit=10
    )
    assert set(page.as_dict()) == {"items", "next_cursor", "total", "total_is_estimate"}
    assert (page.total, page.total_is_estimate, len(page.items)) == (1000, False, 10)
    capped = paginate(
        session,
        select(ActivityRecord),
        id_column=ActivityRecord.id,
        sortable=SORTABLE,
        sort="id",
        total_cap=500,
    )
    assert (capped.total, capped.total_is_estimate) == (500, True)


def test_filtered_last_page_has_no_cursor(session: Session) -> None:
    """A filter narrows the total and the last page ends the walk."""
    page = paginate(
        session,
        select(ActivityRecord).where(ActivityRecord.priority == 0),
        id_column=ActivityRecord.id,
        sortable=SORTABLE,
        sort="id",
        limit=500,
    )
    assert page.total == len(page.items) == 143
    assert page.next_cursor is None


def test_rejects_unlisted_sort_and_bad_limit(session: Session) -> None:
    """Sort keys are whitelisted and the limit is bounded."""
    kwargs = {"id_column": ActivityRecord.id, "sortable": SORTABLE}
    with pytest.raises(InvalidPageRequestError):
        paginate(session, select(ActivityRecord), sort="payload", **kwargs)  # type: ignore[arg-type]
    for limit in (0, 501):
        with pytest.raises(InvalidPageRequestError):
            paginate(session, select(ActivityRecord), sort="id", limit=limit, **kwargs)  # type: ignore[arg-type]


def forge(payload: object) -> str:
    """Encode an arbitrary payload as a cursor string.

    Args:
        payload: JSON-serialisable payload.

    Returns:
        The base64 cursor.
    """
    return base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()


@pytest.mark.parametrize(
    "cursor",
    [
        "not base64 !!",
        "bm90LWpzb24=",
        forge([1, 2]),
        forge({"s": "id", "d": "asc", "v": "a", "i": "b", "x": 1}),
        forge({"s": "priority", "d": "asc", "v": 1, "i": "a"}),
        forge({"s": "id", "d": "desc", "v": "a", "i": "a"}),
        forge({"s": "id", "d": "asc", "v": None, "i": "a"}),
        forge({"s": "id", "d": "asc", "v": ["dt", "nope"], "i": "a"}),
        forge({"s": "id", "d": "asc", "v": ["zz", "x"], "i": "a"}),
        "\u00e9",
    ],
)
def test_tampered_cursors_are_rejected(session: Session, cursor: str) -> None:
    """Malformed or mismatched cursors raise a clear exception."""
    with pytest.raises(InvalidCursorError):
        paginate(
            session,
            select(ActivityRecord),
            id_column=ActivityRecord.id,
            sortable=SORTABLE,
            sort="id",
            cursor=cursor,
        )


def test_value_codec_round_trip_and_limits() -> None:
    """Datetimes survive the codec; None and objects are refused."""
    moment = datetime(2026, 5, 1, 3, tzinfo=UTC)
    assert decode_value(encode_value(moment)) == moment
    with pytest.raises(ValueError, match="unsupported"):
        encode_value(None)
    cursor = encode_cursor("id", "asc", "a", "b")
    assert decode_cursor(cursor, "id", "asc") == ("a", "b")
