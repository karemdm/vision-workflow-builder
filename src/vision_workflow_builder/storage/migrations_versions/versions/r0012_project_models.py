"""Create project_models, the links between projects and the workspace models they use.

Revision ID: 0012
Revises: 0011

Number 0012 is shared with the run tables (B4a): whichever of the two changes merges second takes
the next free number and sets its ``down_revision`` to the other, so the chain stays linear.
"""

import sqlalchemy as sa
from alembic import op

from vision_workflow_builder.storage.base import UtcDateTime

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create ``project_models``; it starts empty."""
    op.create_table(
        "project_models",
        sa.Column("project_id", sa.String(64), nullable=False),
        sa.Column("model_id", sa.String(64), nullable=False),
        sa.Column("added_at", UtcDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("project_id", "model_id", name="pk_project_models"),
        sa.ForeignKeyConstraint(
            ["project_id"],
            ["projects.id"],
            name="fk_project_models_project_id_projects",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["model_id"], ["models.id"], name="fk_project_models_model_id_models", ondelete="CASCADE"
        ),
    )
    op.create_index("ix_project_models_model_id", "project_models", ["model_id"])


def downgrade() -> None:
    """Drop ``project_models``."""
    op.drop_index("ix_project_models_model_id", table_name="project_models")
    op.drop_table("project_models")
