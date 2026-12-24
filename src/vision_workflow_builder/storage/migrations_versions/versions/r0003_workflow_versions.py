"""Create the workflow versions table.

Revision ID: 0003
Revises: 0002
"""

import sqlalchemy as sa
from alembic import op

from vision_workflow_builder.storage.base import UtcDateTime

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

CASCADE = "CASCADE"


def upgrade() -> None:
    """Create ``workflow_versions`` with its unique number per project."""
    op.create_table(
        "workflow_versions",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("document", sa.JSON(), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("created_at", UtcDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_workflow_versions"),
        sa.CheckConstraint("number >= 1", name="ck_workflow_versions_number"),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_workflow_versions_project_id_projects", ondelete=CASCADE
        ),
    )
    op.create_index(
        "uq_workflow_versions_project_id_number", "workflow_versions", ["project_id", "number"], unique=True
    )


def downgrade() -> None:
    """Drop ``workflow_versions``."""
    op.drop_index("uq_workflow_versions_project_id_number", table_name="workflow_versions")
    op.drop_table("workflow_versions")
