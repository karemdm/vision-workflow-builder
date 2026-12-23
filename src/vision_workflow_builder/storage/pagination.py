"""Keyset (cursor) pagination with whitelisted sort keys and a stable id tie-break."""

import base64
import binascii
import json
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime
from typing import Any, cast

from sqlalchemy import ColumnElement, Select, and_, func, or_, select
from sqlalchemy.orm import InstrumentedAttribute, Session

DEFAULT_LIMIT = 50
MAX_LIMIT = 500
DEFAULT_TOTAL_CAP = 100_000
ASCENDING = "asc"
DESCENDING = "desc"
DATETIME_TAG = "dt"


class InvalidCursorError(ValueError):
    """Raised when a cursor is malformed, tampered with or does not match the request."""


class InvalidPageRequestError(ValueError):
    """Raised when the sort key or the limit of a page request is not allowed."""


@dataclass(frozen=True)
class Page:
    """One page of results."""

    items: list[Any]
    next_cursor: str | None
    total: int
    total_is_estimate: bool

    def as_dict(self) -> dict[str, Any]:
        """Return the response shape of list endpoints.

        Returns:
            A dict with ``items``, ``next_cursor``, ``total`` and ``total_is_estimate``.
        """
        return {
            "items": self.items,
            "next_cursor": self.next_cursor,
            "total": self.total,
            "total_is_estimate": self.total_is_estimate,
        }


def encode_value(value: object) -> object:
    """Convert a sort value to a JSON-safe form.

    Args:
        value: A string, number, boolean or datetime.

    Returns:
        The JSON-safe value (datetimes become ``["dt", iso]``).

    Raises:
        ValueError: If the value is ``None`` or of an unsupported type.
    """
    if isinstance(value, datetime):
        return [DATETIME_TAG, value.isoformat()]
    if not isinstance(value, str | int | float | bool):
        raise ValueError(f"unsupported sort value: {value!r}; sort columns must be non-null scalars")
    return value


def decode_value(value: object) -> object:
    """Revert ``encode_value``.

    Args:
        value: A JSON-safe value from a cursor.

    Returns:
        The original value.

    Raises:
        InvalidCursorError: If the value has an unexpected shape.
    """
    if isinstance(value, list):
        if len(value) != 2 or value[0] != DATETIME_TAG or not isinstance(value[1], str):
            raise InvalidCursorError("invalid cursor value")
        try:
            return datetime.fromisoformat(value[1])
        except ValueError as error:
            raise InvalidCursorError("invalid cursor value") from error
    if not isinstance(value, str | int | float | bool):
        raise InvalidCursorError("invalid cursor value")
    return value


def encode_cursor(sort: str, direction: str, sort_value: object, row_id: object) -> str:
    """Build an opaque cursor from the last row of a page.

    Args:
        sort: Sort key name.
        direction: ``asc`` or ``desc``.
        sort_value: Value of the sort column in the last row.
        row_id: Id of the last row.

    Returns:
        A URL-safe base64 string.
    """
    payload = {"s": sort, "d": direction, "v": encode_value(sort_value), "i": encode_value(row_id)}
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii")


def decode_cursor(cursor: str, sort: str, direction: str) -> tuple[Any, Any]:
    """Validate a cursor and extract the last seen values.

    Args:
        cursor: Cursor received from a client.
        sort: Sort key of the current request.
        direction: Direction of the current request.

    Returns:
        The sort value and the id of the last row of the previous page.

    Raises:
        InvalidCursorError: If the cursor is malformed, tampered with, or issued for another sort.
    """
    try:
        payload = json.loads(base64.urlsafe_b64decode(cursor.encode("ascii")))
    except (binascii.Error, ValueError, UnicodeError) as error:
        raise InvalidCursorError("cursor is not valid") from error
    if not isinstance(payload, dict) or set(payload) != {"s", "d", "v", "i"}:
        raise InvalidCursorError("cursor has an unexpected structure")
    if payload["s"] != sort or payload["d"] != direction:
        raise InvalidCursorError("cursor was issued for a different sort order")
    return decode_value(payload["v"]), decode_value(payload["i"])


def keyset_condition(
    sort_column: InstrumentedAttribute[Any],
    id_column: InstrumentedAttribute[Any],
    direction: str,
    last: tuple[Any, Any],
) -> ColumnElement[bool]:
    """Build the WHERE clause that selects rows after a cursor position.

    Args:
        sort_column: Column being sorted on.
        id_column: Unique id column used as tie-break.
        direction: ``asc`` or ``desc``.
        last: Sort value and id of the last row already returned.

    Returns:
        A SQLAlchemy boolean expression.
    """
    value, row_id = last
    ascending = direction == ASCENDING
    if sort_column.key == id_column.key:
        return cast("ColumnElement[bool]", id_column > row_id if ascending else id_column < row_id)
    if ascending:
        return or_(sort_column > value, and_(sort_column == value, id_column > row_id))
    return or_(sort_column < value, and_(sort_column == value, id_column < row_id))


def count_total(
    session: Session, query: Select[Any], id_column: InstrumentedAttribute[Any], cap: int
) -> tuple[int, bool]:
    """Count the rows of a query, capped so huge tables stay cheap.

    Args:
        session: Read session.
        query: Filtered query (without cursor condition).
        id_column: Id column of the entity.
        cap: Count above which the total is reported as an estimate.

    Returns:
        The total (or ``cap`` when exceeded) and whether it is an estimate.
    """
    capped = query.with_only_columns(id_column).order_by(None).limit(cap + 1).subquery()
    counted = session.scalar(select(func.count()).select_from(capped)) or 0
    if counted > cap:
        return cap, True
    return counted, False


def paginate(
    session: Session,
    query: Select[Any],
    *,
    id_column: InstrumentedAttribute[Any],
    sortable: Mapping[str, InstrumentedAttribute[Any]],
    sort: str,
    descending: bool = False,
    limit: int = DEFAULT_LIMIT,
    cursor: str | None = None,
    total_cap: int = DEFAULT_TOTAL_CAP,
) -> Page:
    """Fetch one page of entities with keyset pagination.

    Args:
        session: Read session.
        query: ``select(Entity)`` with the filters already applied.
        id_column: Unique id column of the entity (the stable tie-break).
        sortable: Whitelist mapping sort key names to columns; columns must be non-null.
        sort: Requested sort key.
        descending: Whether to sort in descending order.
        limit: Page size, between 1 and ``MAX_LIMIT``.
        cursor: Opaque cursor from the previous page, if any.
        total_cap: Counts above this value are reported as estimates.

    Returns:
        The page, with ``next_cursor`` set when more rows exist.

    Raises:
        InvalidPageRequestError: If the sort key is not whitelisted or the limit is out of range.
    """
    if sort not in sortable:
        raise InvalidPageRequestError(f"cannot sort by {sort!r}; allowed: {sorted(sortable)}")
    if not 1 <= limit <= MAX_LIMIT:
        raise InvalidPageRequestError(f"limit must be between 1 and {MAX_LIMIT}")
    sort_column = sortable[sort]
    direction = DESCENDING if descending else ASCENDING
    total, estimate = count_total(session, query, id_column, total_cap)
    page_query = query
    if cursor is not None:
        last = decode_cursor(cursor, sort, direction)
        page_query = page_query.where(keyset_condition(sort_column, id_column, direction, last))
    order = [sort_column, id_column] if sort_column.key != id_column.key else [id_column]
    ordering = [column.desc() if descending else column.asc() for column in order]
    rows = list(session.scalars(page_query.order_by(*ordering).limit(limit + 1)).all())
    items = rows[:limit]
    next_cursor = None
    if len(rows) > limit:
        tail = items[-1]
        next_cursor = encode_cursor(
            sort, direction, getattr(tail, sort_column.key), getattr(tail, id_column.key)
        )
    return Page(items=items, next_cursor=next_cursor, total=total, total_is_estimate=estimate)
