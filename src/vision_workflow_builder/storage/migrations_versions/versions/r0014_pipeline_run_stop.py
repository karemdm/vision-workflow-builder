"""Add pipeline_runs.stop_requested_at, the stored flag of Stop (docs/design/13-slice1-contracts.md §4).

Revision ID: 0014
Revises: 0013

Runs cancelled by Stop end without an error, exactly as a cancel of one block run, so the block runs
alone cannot tell Stop apart; the flag is set in the write that cancels and makes the pipeline run end
``cancelled``.
"""

import sqlalchemy as sa
from alembic import op

from vision_workflow_builder.storage.base import UtcDateTime

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add the nullable column; existing runs were never stopped."""
    op.add_column("pipeline_runs", sa.Column("stop_requested_at", UtcDateTime(), nullable=True))


def downgrade() -> None:
    """Drop the column."""
    op.drop_column("pipeline_runs", "stop_requested_at")
