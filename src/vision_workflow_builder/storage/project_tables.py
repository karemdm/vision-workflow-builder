"""Tables of the projects domain: projects, cached project state, classes, tasks, jobs, items, groups."""

from datetime import datetime
from typing import Any

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    CheckConstraint,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from vision_workflow_builder.storage.base import Base, TimestampMixin, UtcDateTime

CASCADE = "CASCADE"


SOURCE_KINDS = ("folder", "upload", "video")
ITEM_KINDS = ("image", "frame")
JOB_STAGES = ("annotation", "validation", "accepted")
JOB_STATES = ("new", "in_progress", "completed", "rejected")


def one_of(column: str, values: tuple[str, ...]) -> str:
    """Build a CHECK expression that limits a column to fixed values.

    Args:
        column: Column name.
        values: Allowed values (they mirror the enums of the domain packages).

    Returns:
        SQL text such as ``kind IN ('image', 'frame')``.
    """
    quoted = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({quoted})"


class Project(TimestampMixin, Base):
    """A project; archived projects are hidden and trashed ones await purge, both keep their data."""

    __tablename__ = "projects"
    __table_args__ = (
        Index("ix_projects_name_id", "name", "id"),
        Index("ix_projects_created_at_id", "created_at", "id"),
        Index("ix_projects_updated_at_id", "updated_at", "id"),
        Index("ix_projects_deleted_at_id", "deleted_at", "id"),
        Index(
            "uq_projects_active_name",
            "name",
            unique=True,
            sqlite_where=text("archived_at IS NULL AND deleted_at IS NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    annotation_types: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    store_revision: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    archived_at: Mapped[datetime | None] = mapped_column(UtcDateTime(), nullable=True)
    deleted_at: Mapped[datetime | None] = mapped_column(UtcDateTime(), nullable=True)


class ProjectState(Base):
    """What the Home and trash lists read per project without recomputing it (migration 0016).

    ``pipeline_word`` is ``None`` while unknown (before the first computation); readers then compute it.
    It is kept by ``orchestration.project_states``; ``trash_bytes`` is measured when the project is moved
    to the trash and cleared when it is restored.
    """

    __tablename__ = "project_states"
    __table_args__ = (
        Index("ix_project_states_pipeline_word", "pipeline_word"),
        CheckConstraint("running_blocks >= 0", name="running_blocks"),
    )

    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete=CASCADE), primary_key=True, nullable=False
    )
    pipeline_word: Mapped[str | None] = mapped_column(String(32), nullable=True)
    running_blocks: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    trash_bytes: Mapped[int | None] = mapped_column(BigInteger, nullable=True)


class ProjectClass(TimestampMixin, Base):
    """An entry of a project's class catalog; the id never changes and is never reused."""

    __tablename__ = "project_classes"
    __table_args__ = (
        Index("ix_project_classes_project_id_position", "project_id", "position"),
        Index(
            "uq_project_classes_active_name",
            "project_id",
            "name",
            unique=True,
            sqlite_where=text("archived_at IS NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete=CASCADE), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    color: Mapped[str | None] = mapped_column(String(16), nullable=True)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    archived_at: Mapped[datetime | None] = mapped_column(UtcDateTime(), nullable=True)


class Task(TimestampMixin, Base):
    """One batch of data brought in by one import."""

    __tablename__ = "tasks"
    __table_args__ = (
        Index("ix_tasks_project_id_created_at_id", "project_id", "created_at", "id"),
        Index("ix_tasks_project_id_name_id", "project_id", "name", "id"),
        CheckConstraint(one_of("source_kind", SOURCE_KINDS), name="source_kind"),
        CheckConstraint("job_size > 0 AND item_count >= 0", name="counts"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete=CASCADE), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    source_kind: Mapped[str] = mapped_column(String(16), nullable=False)
    job_size: Mapped[int] = mapped_column(Integer, nullable=False)
    item_count: Mapped[int] = mapped_column(Integer, nullable=False)
    blob_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False, default=0)
    """Size of the distinct blobs its items use (``tasks.task_bytes``, migration 0016)."""


class Video(TimestampMixin, Base):
    """A source video whose frames are items of a task."""

    __tablename__ = "videos"
    __table_args__ = (
        Index("ix_videos_task_id_id", "task_id", "id"),
        CheckConstraint("size_bytes >= 0", name="size_bytes"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id", ondelete=CASCADE), nullable=False)
    blob_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    source_name: Mapped[str] = mapped_column(String(500), nullable=False)
    duration_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)


class Job(TimestampMixin, Base):
    """An annotation job: a slice of a task covering ``item_count`` items from ``start_position``."""

    __tablename__ = "jobs"
    __table_args__ = (
        Index("ix_jobs_task_id_sequence_id", "task_id", "sequence", "id"),
        Index("ix_jobs_task_id_updated_at_id", "task_id", "updated_at", "id"),
        Index("ix_jobs_task_id_stage_state", "task_id", "stage", "state"),
        Index("ix_jobs_task_id_assignee", "task_id", "assignee"),
        Index("uq_jobs_task_id_sequence", "task_id", "sequence", unique=True),
        CheckConstraint(one_of("stage", JOB_STAGES), name="stage"),
        CheckConstraint(one_of("state", JOB_STATES), name="state"),
        CheckConstraint("sequence >= 0 AND start_position >= 0 AND item_count > 0", name="range"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id", ondelete=CASCADE), nullable=False)
    sequence: Mapped[int] = mapped_column(Integer, nullable=False)
    start_position: Mapped[int] = mapped_column(Integer, nullable=False)
    item_count: Mapped[int] = mapped_column(Integer, nullable=False)
    stage: Mapped[str] = mapped_column(String(16), nullable=False)
    state: Mapped[str] = mapped_column(String(16), nullable=False)
    assignee: Mapped[str | None] = mapped_column(String(200), nullable=True)
    comments: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)


class Item(TimestampMixin, Base):
    """An image or a video frame; ``position`` orders the items of a task starting at 0."""

    __tablename__ = "items"
    __table_args__ = (
        Index("uq_items_task_id_position", "task_id", "position", unique=True),
        Index("ix_items_blob_hash", "blob_hash"),
        Index("ix_items_video_id_frame_index", "video_id", "frame_index"),
        CheckConstraint(one_of("kind", ITEM_KINDS), name="kind"),
        CheckConstraint("position >= 0 AND size_bytes >= 0", name="counts"),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    task_id: Mapped[str] = mapped_column(ForeignKey("tasks.id", ondelete=CASCADE), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    blob_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    size_bytes: Mapped[int] = mapped_column(Integer, nullable=False)
    source_path: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_name: Mapped[str] = mapped_column(String(500), nullable=False)
    video_id: Mapped[str | None] = mapped_column(ForeignKey("videos.id", ondelete=CASCADE), nullable=True)
    frame_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    timestamp_seconds: Mapped[float | None] = mapped_column(Float, nullable=True)
    predict_only: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    """Imported for prediction only (decision 31, migration 0015): out of the measure set and Annotate."""


class ItemGroup(TimestampMixin, Base):
    """A set of items that must stay together when splitting (video, near-duplicates, user)."""

    __tablename__ = "item_groups"
    __table_args__ = (Index("ix_item_groups_project_id_kind", "project_id", "kind"),)

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_id: Mapped[str] = mapped_column(ForeignKey("projects.id", ondelete=CASCADE), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    parameters: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)


class ItemGroupMember(Base):
    """Membership of an item in a group; an item may belong to several groups."""

    __tablename__ = "item_group_members"
    __table_args__ = (Index("ix_item_group_members_item_id_group_id", "item_id", "group_id"),)

    group_id: Mapped[str] = mapped_column(
        ForeignKey("item_groups.id", ondelete=CASCADE), primary_key=True, nullable=False
    )
    item_id: Mapped[str] = mapped_column(
        ForeignKey("items.id", ondelete=CASCADE), primary_key=True, nullable=False
    )
