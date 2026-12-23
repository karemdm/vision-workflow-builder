"""Create the projects, class catalog, tasks, videos, jobs, items and groups tables.

Revision ID: 0002
Revises: 0001
"""

import sqlalchemy as sa
from alembic import op

from vision_workflow_builder.storage.base import UtcDateTime

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

CASCADE = "CASCADE"


def timestamps() -> list[sa.Column[object]]:
    """Build the ``created_at`` and ``updated_at`` columns.

    Returns:
        Two fresh column objects.
    """
    return [
        sa.Column("created_at", UtcDateTime(), nullable=False),
        sa.Column("updated_at", UtcDateTime(), nullable=False),
    ]


def create_project_tables() -> None:
    """Create projects, their class catalog and the groups."""
    op.create_table(
        "projects",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("archived_at", UtcDateTime(), nullable=True),
        *timestamps(),
        sa.PrimaryKeyConstraint("id", name="pk_projects"),
    )
    op.create_index("ix_projects_name_id", "projects", ["name", "id"])
    op.create_index("ix_projects_created_at_id", "projects", ["created_at", "id"])
    op.create_index("ix_projects_updated_at_id", "projects", ["updated_at", "id"])
    op.create_index(
        "uq_projects_active_name",
        "projects",
        ["name"],
        unique=True,
        sqlite_where=sa.text("archived_at IS NULL"),
    )
    op.create_table(
        "project_classes",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("color", sa.String(16), nullable=True),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("archived_at", UtcDateTime(), nullable=True),
        *timestamps(),
        sa.PrimaryKeyConstraint("id", name="pk_project_classes"),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_project_classes_project_id_projects", ondelete=CASCADE
        ),
    )
    op.create_index("ix_project_classes_project_id_position", "project_classes", ["project_id", "position"])
    op.create_index(
        "uq_project_classes_active_name",
        "project_classes",
        ["project_id", "name"],
        unique=True,
        sqlite_where=sa.text("archived_at IS NULL"),
    )
    op.create_table(
        "item_groups",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("name", sa.String(200), nullable=True),
        sa.Column("parameters", sa.JSON(), nullable=False),
        *timestamps(),
        sa.PrimaryKeyConstraint("id", name="pk_item_groups"),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_item_groups_project_id_projects", ondelete=CASCADE
        ),
    )
    op.create_index("ix_item_groups_project_id_kind", "item_groups", ["project_id", "kind"])


def create_task_tables() -> None:
    """Create tasks, videos, jobs, items and group membership."""
    op.create_table(
        "tasks",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("source_kind", sa.String(16), nullable=False),
        sa.Column("job_size", sa.Integer(), nullable=False),
        sa.Column("item_count", sa.Integer(), nullable=False),
        *timestamps(),
        sa.PrimaryKeyConstraint("id", name="pk_tasks"),
        sa.CheckConstraint("source_kind IN ('folder', 'upload', 'video')", name="ck_tasks_source_kind"),
        sa.CheckConstraint("job_size > 0 AND item_count >= 0", name="ck_tasks_counts"),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_tasks_project_id_projects", ondelete=CASCADE
        ),
    )
    op.create_index("ix_tasks_project_id_created_at_id", "tasks", ["project_id", "created_at", "id"])
    op.create_index("ix_tasks_project_id_name_id", "tasks", ["project_id", "name", "id"])
    op.create_table(
        "videos",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("task_id", sa.String(64), nullable=False),
        sa.Column("blob_hash", sa.String(64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("source_name", sa.String(500), nullable=False),
        sa.Column("duration_seconds", sa.Float(), nullable=True),
        *timestamps(),
        sa.PrimaryKeyConstraint("id", name="pk_videos"),
        sa.CheckConstraint("size_bytes >= 0", name="ck_videos_size_bytes"),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], name="fk_videos_task_id_tasks", ondelete=CASCADE),
    )
    op.create_index("ix_videos_task_id_id", "videos", ["task_id", "id"])
    op.create_table(
        "jobs",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("task_id", sa.String(64), nullable=False),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("start_position", sa.Integer(), nullable=False),
        sa.Column("item_count", sa.Integer(), nullable=False),
        sa.Column("stage", sa.String(16), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("assignee", sa.String(200), nullable=True),
        sa.Column("comments", sa.JSON(), nullable=False),
        *timestamps(),
        sa.PrimaryKeyConstraint("id", name="pk_jobs"),
        sa.CheckConstraint("stage IN ('annotation', 'validation', 'accepted')", name="ck_jobs_stage"),
        sa.CheckConstraint("state IN ('new', 'in_progress', 'completed', 'rejected')", name="ck_jobs_state"),
        sa.CheckConstraint("sequence >= 0 AND start_position >= 0 AND item_count > 0", name="ck_jobs_range"),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], name="fk_jobs_task_id_tasks", ondelete=CASCADE),
    )
    op.create_index("ix_jobs_task_id_sequence_id", "jobs", ["task_id", "sequence", "id"])
    op.create_index("ix_jobs_task_id_updated_at_id", "jobs", ["task_id", "updated_at", "id"])
    op.create_index("ix_jobs_task_id_stage_state", "jobs", ["task_id", "stage", "state"])
    op.create_index("ix_jobs_task_id_assignee", "jobs", ["task_id", "assignee"])
    op.create_index("uq_jobs_task_id_sequence", "jobs", ["task_id", "sequence"], unique=True)
    op.create_table(
        "items",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("task_id", sa.String(64), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("blob_hash", sa.String(64), nullable=False),
        sa.Column("size_bytes", sa.Integer(), nullable=False),
        sa.Column("source_path", sa.Text(), nullable=True),
        sa.Column("source_name", sa.String(500), nullable=False),
        sa.Column("video_id", sa.String(64), nullable=True),
        sa.Column("frame_index", sa.Integer(), nullable=True),
        sa.Column("timestamp_seconds", sa.Float(), nullable=True),
        *timestamps(),
        sa.PrimaryKeyConstraint("id", name="pk_items"),
        sa.CheckConstraint("kind IN ('image', 'frame')", name="ck_items_kind"),
        sa.CheckConstraint("position >= 0 AND size_bytes >= 0", name="ck_items_counts"),
        sa.ForeignKeyConstraint(["task_id"], ["tasks.id"], name="fk_items_task_id_tasks", ondelete=CASCADE),
        sa.ForeignKeyConstraint(
            ["video_id"], ["videos.id"], name="fk_items_video_id_videos", ondelete=CASCADE
        ),
    )
    op.create_index("uq_items_task_id_position", "items", ["task_id", "position"], unique=True)
    op.create_index("ix_items_blob_hash", "items", ["blob_hash"])
    op.create_index("ix_items_video_id_frame_index", "items", ["video_id", "frame_index"])
    op.create_table(
        "item_group_members",
        sa.Column("group_id", sa.String(64), nullable=False),
        sa.Column("item_id", sa.String(64), nullable=False),
        sa.PrimaryKeyConstraint("group_id", "item_id", name="pk_item_group_members"),
        sa.ForeignKeyConstraint(
            ["group_id"],
            ["item_groups.id"],
            name="fk_item_group_members_group_id_item_groups",
            ondelete=CASCADE,
        ),
        sa.ForeignKeyConstraint(
            ["item_id"], ["items.id"], name="fk_item_group_members_item_id_items", ondelete=CASCADE
        ),
    )
    op.create_index("ix_item_group_members_item_id_group_id", "item_group_members", ["item_id", "group_id"])


def upgrade() -> None:
    """Create the projects domain tables."""
    create_project_tables()
    create_task_tables()


def downgrade() -> None:
    """Drop the projects domain tables, children first."""
    for table in (
        "item_group_members",
        "items",
        "jobs",
        "videos",
        "tasks",
        "item_groups",
        "project_classes",
        "projects",
    ):
        op.drop_table(table)
