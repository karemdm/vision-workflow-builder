"""Create the pipeline versions table (saved canvas versions).

Revision ID: 0011
Revises: 0010
"""

import sqlalchemy as sa
from alembic import op

from vision_workflow_builder.storage.base import UtcDateTime

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None

CASCADE = "CASCADE"


def upgrade() -> None:
    """Create ``pipeline_versions`` with its unique number per project."""
    op.create_table(
        "pipeline_versions",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("document", sa.JSON(), nullable=False),
        sa.Column("content_hash", sa.String(64), nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("created_at", UtcDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_pipeline_versions"),
        sa.CheckConstraint("number >= 1", name="ck_pipeline_versions_number"),
        sa.ForeignKeyConstraint(
            ["project_id"], ["projects.id"], name="fk_pipeline_versions_project_id_projects", ondelete=CASCADE
        ),
    )
    op.create_index(
        "uq_pipeline_versions_project_id_number", "pipeline_versions", ["project_id", "number"], unique=True
    )


def downgrade() -> None:
    """Drop ``pipeline_versions`` and the canvas versions it holds."""
    op.drop_index("uq_pipeline_versions_project_id_number", table_name="pipeline_versions")
    op.drop_table("pipeline_versions")
