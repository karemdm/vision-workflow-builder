from datetime import UTC, datetime, timedelta, timezone

import pytest
from sqlalchemy import Integer, create_engine
from sqlalchemy.orm import Mapped, Session, mapped_column

from vision_workflow_builder.storage.base import Base, TimestampMixin, UtcDateTime, utc_now


class Sample(TimestampMixin, Base):
    """Table used to exercise the mixin."""

    __tablename__ = "sample_for_base_tests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)


def test_utc_now_is_aware() -> None:
    """The helper returns timezone-aware UTC."""
    assert utc_now().tzinfo is UTC


def test_naming_convention_is_applied() -> None:
    """Primary keys get deterministic names."""
    assert Sample.__table__.primary_key.name == "pk_sample_for_base_tests"


def test_round_trip_restores_utc() -> None:
    """Stored timestamps come back aware and converted to UTC."""
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    zone = timezone(timedelta(hours=-3))
    with Session(engine) as session:
        session.add(Sample(id=1))
        session.commit()
        row = session.get(Sample, 1)
        assert row is not None
        assert row.created_at.tzinfo is not None
        assert row.updated_at == row.created_at
        row.created_at = datetime(2026, 1, 1, 9, 0, tzinfo=zone)
        session.commit()
        session.expire_all()
        assert session.get(Sample, 1).created_at == datetime(2026, 1, 1, 12, 0, tzinfo=UTC)  # type: ignore[union-attr]


def test_naive_datetime_is_rejected() -> None:
    """Naive values are refused on bind and None passes through."""
    column = UtcDateTime()
    with pytest.raises(ValueError, match="naive"):
        column.process_bind_param(datetime(2026, 1, 1), None)  # type: ignore[arg-type]
    assert column.process_bind_param(None, None) is None  # type: ignore[arg-type]
    assert column.process_result_value(None, None) is None  # type: ignore[arg-type]
    aware = datetime(2026, 1, 1, tzinfo=UTC)
    assert column.process_result_value(aware, None) == aware  # type: ignore[arg-type]


def test_insert_uses_one_timestamp_for_both_columns(monkeypatch: pytest.MonkeyPatch) -> None:
    """A new row gets equal created_at and updated_at even when the clock moves between columns."""
    ticks = iter(datetime(2026, 1, 1, 0, 0, second, tzinfo=UTC) for second in range(10))
    monkeypatch.setattr("vision_workflow_builder.storage.base.utc_now", lambda: next(ticks))
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine) as session:
        session.add(Sample(id=7))
        session.commit()
        row = session.get(Sample, 7)
        assert row is not None
        assert row.created_at == row.updated_at
