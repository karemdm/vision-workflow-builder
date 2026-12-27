"""Create the run tables: pipeline runs, block runs, their resolved inputs and their files.

Revision ID: 0013
Revises: 0012
"""

import sqlalchemy as sa
from alembic import op

from vision_workflow_builder.storage.base import UtcDateTime

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None

CASCADE = "CASCADE"
SET_NULL = "SET NULL"


def create_pipeline_runs() -> None:
    """Create ``pipeline_runs`` with its listing index."""
    op.create_table(
        "pipeline_runs",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("version_number", sa.Integer(), nullable=False),
        sa.Column("scope", sa.String(16), nullable=False),
        sa.Column("root_block_id", sa.String(200), nullable=True),
        sa.Column("plan", sa.JSON(), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("finished_at", UtcDateTime(), nullable=True),
        sa.Column("created_at", UtcDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_pipeline_runs"),
        sa.CheckConstraint("scope IN ('block', 'from', 'all', 'selected')", name="ck_pipeline_runs_scope"),
        sa.CheckConstraint(
            "state IN ('running', 'done', 'partly_failed', 'failed', 'cancelled')",
            name="ck_pipeline_runs_state",
        ),
        sa.CheckConstraint("version_number >= 1", name="ck_pipeline_runs_version_number"),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_pipeline_runs_project_id_projects", ondelete=CASCADE
        ),
    )
    op.create_index(
        "ix_pipeline_runs_project_id_created_at_id", "pipeline_runs", ["project_id", "created_at", "id"]
    )


def create_block_runs() -> None:
    """Create ``block_runs`` with the indexes of the runs list, the hook and reconcile."""
    op.create_table(
        "block_runs",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("pipeline_run_id", sa.String(64), nullable=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("block_id", sa.String(200), nullable=True),
        sa.Column("block_type", sa.String(100), nullable=False),
        sa.Column("block_version", sa.Integer(), nullable=False),
        sa.Column("action", sa.String(100), nullable=True),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("adopted", sa.Boolean(), nullable=False),
        sa.Column("activity_id", sa.String(64), nullable=True),
        sa.Column("params_hash", sa.String(64), nullable=False),
        sa.Column("fingerprint", sa.String(64), nullable=True),
        sa.Column("fingerprint_parts", sa.JSON(), nullable=False),
        sa.Column("outputs", sa.JSON(), nullable=False),
        sa.Column("error", sa.JSON(), nullable=True),
        sa.Column("bytes_input", sa.Integer(), nullable=False),
        sa.Column("bytes_output", sa.Integer(), nullable=False),
        sa.Column("bytes_tmp", sa.Integer(), nullable=False),
        sa.Column("started_at", UtcDateTime(), nullable=True),
        sa.Column("finished_at", UtcDateTime(), nullable=True),
        sa.Column("created_at", UtcDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_block_runs"),
        sa.CheckConstraint("kind IN ('block', 'action')", name="ck_block_runs_kind"),
        sa.CheckConstraint(
            "state IN ('queued', 'waiting_deps', 'running', 'waiting_user', 'done', 'failed', 'cancelled',"
            " 'output_removed')",
            name="ck_block_runs_state",
        ),
        sa.CheckConstraint(
            "(kind = 'block' AND block_id IS NOT NULL AND action IS NULL)"
            " OR (kind = 'action' AND action IS NOT NULL)",
            name="ck_block_runs_kind_fields",
        ),
        sa.CheckConstraint("block_version >= 1", name="ck_block_runs_block_version"),
        sa.CheckConstraint(
            "bytes_input >= 0 AND bytes_output >= 0 AND bytes_tmp >= 0", name="ck_block_runs_bytes"
        ),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_block_runs_project_id_projects", ondelete=CASCADE
        ),
        sa.ForeignKeyConstraint(
            ["pipeline_run_id"],
            ["pipeline_runs.id"],
            name="fk_block_runs_pipeline_run_id_pipeline_runs",
            ondelete=SET_NULL,
        ),
    )
    op.create_index(
        "ix_block_runs_project_id_block_id_created_at_id",
        "block_runs",
        ["project_id", "block_id", "created_at", "id"],
    )
    op.create_index("ix_block_runs_activity_id", "block_runs", ["activity_id"])
    op.create_index("ix_block_runs_project_id_state", "block_runs", ["project_id", "state"])
    op.create_index("ix_block_runs_pipeline_run_id", "block_runs", ["pipeline_run_id"])


def create_block_run_inputs() -> None:
    """Create ``block_run_inputs``; the upstream link becomes null when its run row goes."""
    op.create_table(
        "block_run_inputs",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("block_run_id", sa.String(64), nullable=False),
        sa.Column("port", sa.String(100), nullable=False),
        sa.Column("upstream_block_run_id", sa.String(64), nullable=True),
        sa.Column("upstream_fingerprint", sa.String(64), nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_block_run_inputs"),
        sa.ForeignKeyConstraint(
            ["block_run_id"],
            ["block_runs.id"],
            name="fk_block_run_inputs_block_run_id_block_runs",
            ondelete=CASCADE,
        ),
        sa.ForeignKeyConstraint(
            ["upstream_block_run_id"],
            ["block_runs.id"],
            name="fk_block_run_inputs_upstream_block_run_id_block_runs",
            ondelete=SET_NULL,
        ),
    )
    op.create_index(
        "uq_block_run_inputs_block_run_id_port_upstream",
        "block_run_inputs",
        ["block_run_id", "port", "upstream_block_run_id"],
        unique=True,
    )
    op.create_index(
        "ix_block_run_inputs_upstream_block_run_id", "block_run_inputs", ["upstream_block_run_id"]
    )


def create_artifacts() -> None:
    """Create ``artifacts`` with one row per path of a block run."""
    op.create_table(
        "artifacts",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("block_run_id", sa.String(64), nullable=False),
        sa.Column("role", sa.String(16), nullable=False),
        sa.Column("location", sa.String(16), nullable=False),
        sa.Column("path", sa.Text(), nullable=False),
        sa.Column("bytes", sa.Integer(), nullable=False),
        sa.Column("created_at", UtcDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_artifacts"),
        sa.CheckConstraint("role IN ('input', 'output', 'tmp')", name="ck_artifacts_role"),
        sa.CheckConstraint("location IN ('run', 'activity')", name="ck_artifacts_location"),
        sa.CheckConstraint("bytes >= 0", name="ck_artifacts_bytes"),
        sa.ForeignKeyConstraint(
            ["block_run_id"], ["block_runs.id"], name="fk_artifacts_block_run_id_block_runs", ondelete=CASCADE
        ),
    )
    op.create_index("uq_artifacts_block_run_id_path", "artifacts", ["block_run_id", "path"], unique=True)


def upgrade() -> None:
    """Create the four run tables in foreign-key order."""
    create_pipeline_runs()
    create_block_runs()
    create_block_run_inputs()
    create_artifacts()


def downgrade() -> None:
    """Drop the run tables and every run they hold (the files on disk stay)."""
    for table in ("artifacts", "block_run_inputs", "block_runs", "pipeline_runs"):
        op.drop_table(table)
