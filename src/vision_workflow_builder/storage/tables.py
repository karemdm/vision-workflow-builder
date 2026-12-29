"""Phase-1 tables: persisted activities and the event log."""

from typing import Any

from sqlalchemy import JSON, Boolean, Float, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from vision_workflow_builder.storage.base import Base, CreatedAtMixin, TimestampMixin


class ActivityRecord(TimestampMixin, Base):
    """A queued, running or finished activity (import, training, inference...)."""

    __tablename__ = "activity_records"
    __table_args__ = (
        Index(
            "ix_activity_records_queue_status_priority_position", "queue", "status", "priority", "position"
        ),
        Index("ix_activity_records_created_at_id", "created_at", "id"),
        Index("ix_activity_records_project_id_created_at_id", "project_id", "created_at", "id"),
        Index("ix_activity_records_kind_status_created_at", "kind", "status", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    project_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    queue: Mapped[str] = mapped_column(String(64), nullable=False)
    priority: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    position: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(32), nullable=False)
    progress: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    message: Mapped[str] = mapped_column(String, nullable=False, default="")
    after: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resumable: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)


class Event(CreatedAtMixin, Base):
    """An entry of the append-only event log; ``id`` is monotonic and never reused."""

    __tablename__ = "events"
    __table_args__ = (
        Index("ix_events_activity_id", "activity_id"),
        Index("ix_events_project_id", "project_id"),
        Index("ix_events_created_at", "created_at"),
        {"sqlite_autoincrement": True},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    kind: Mapped[str] = mapped_column(String(64), nullable=False)
    activity_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    project_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
