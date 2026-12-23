"""Declarative base, naming conventions and UTC timestamp helpers."""

from datetime import UTC, datetime

from sqlalchemy import DateTime, MetaData
from sqlalchemy.engine import Dialect
from sqlalchemy.engine.default import DefaultExecutionContext
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column
from sqlalchemy.types import TypeDecorator

NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


def utc_now() -> datetime:
    """Return the current time as a timezone-aware UTC datetime.

    Returns:
        The current UTC time.
    """
    return datetime.now(UTC)


def insert_timestamp(context: DefaultExecutionContext) -> datetime:
    """Give ``created_at`` and ``updated_at`` the same value when a row is inserted.

    Whichever column is computed first takes the current time; the other reuses it, so a new row
    never looks edited before it was created.

    Args:
        context: SQLAlchemy execution context of the INSERT.

    Returns:
        The timestamp already chosen for this row, or the current UTC time.
    """
    parameters = context.current_parameters or {}
    for name in ("created_at", "updated_at"):
        value = parameters.get(name)
        if isinstance(value, datetime):
            return value
    return utc_now()


class Base(DeclarativeBase):
    """Base class of every table; carries the naming conventions."""

    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class UtcDateTime(TypeDecorator[datetime]):
    """Timezone-aware datetime stored as UTC (SQLite drops the offset, so it is restored on read)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Convert a value to UTC before storing it.

        Args:
            value: Datetime to store; it must be timezone-aware.
            dialect: Active dialect.

        Returns:
            The value in UTC, or ``None``.

        Raises:
            ValueError: If the datetime is naive.
        """
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError("naive datetimes are not accepted; use timezone-aware UTC values")
        return value.astimezone(UTC)

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        """Attach the UTC timezone to a stored value.

        Args:
            value: Datetime read from the database.
            dialect: Active dialect.

        Returns:
            The value as timezone-aware UTC, or ``None``.
        """
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)


class CreatedAtMixin:
    """Adds a ``created_at`` UTC column."""

    created_at: Mapped[datetime] = mapped_column(UtcDateTime(), default=insert_timestamp, nullable=False)


class TimestampMixin(CreatedAtMixin):
    """Adds ``created_at`` and ``updated_at`` UTC columns."""

    updated_at: Mapped[datetime] = mapped_column(
        UtcDateTime(), default=insert_timestamp, onupdate=utc_now, nullable=False
    )
