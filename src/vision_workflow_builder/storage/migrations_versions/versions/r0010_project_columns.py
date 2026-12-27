"""Add project description, annotation types, store revision and trash time; make the name index trash-aware.

Revision ID: 0010
Revises: 0008
"""

import sqlalchemy as sa
from alembic import op

from vision_workflow_builder.storage.base import UtcDateTime

revision = "0010"
down_revision = "0008"
branch_labels = None
depends_on = None

INDEX = "uq_projects_active_name"


def recreate_name_index(condition: str) -> None:
    """Drop the unique active-name index of projects and create it again with another condition.

    Args:
        condition: SQL condition of the partial index.
    """
    op.drop_index(INDEX, table_name="projects")
    op.create_index(INDEX, "projects", ["name"], unique=True, sqlite_where=sa.text(condition))


def upgrade() -> None:
    """Add the columns (existing projects get empty defaults) and let a trashed project free its name."""
    op.add_column("projects", sa.Column("description", sa.Text(), nullable=True))
    op.add_column(
        "projects", sa.Column("annotation_types", sa.JSON(), nullable=False, server_default=sa.text("'[]'"))
    )
    op.add_column(
        "projects", sa.Column("store_revision", sa.Integer(), nullable=False, server_default=sa.text("0"))
    )
    op.add_column("projects", sa.Column("deleted_at", UtcDateTime(), nullable=True))
    recreate_name_index("archived_at IS NULL AND deleted_at IS NULL")


def downgrade() -> None:
    """Delete the trashed projects, restore the old name index and drop the columns."""
    op.execute("DELETE FROM projects WHERE deleted_at IS NOT NULL")
    recreate_name_index("archived_at IS NULL")
    for column in ("deleted_at", "store_revision", "annotation_types", "description"):
        op.drop_column("projects", column)
