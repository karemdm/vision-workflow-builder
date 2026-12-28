"""Add items.predict_only, the flag of an Import "for prediction only" (10-project-pipeline.md §0, 31).

Revision ID: 0015
Revises: 0014

Items imported for prediction only receive predictions and stay out of the measure set and out of Annotate's
queue. The flag is stored per item, so an import into an existing task can add such items to a task that
already holds others.
"""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add the column; existing items were imported for every use."""
    op.add_column("items", sa.Column("predict_only", sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade() -> None:
    """Drop the column."""
    op.drop_column("items", "predict_only")
