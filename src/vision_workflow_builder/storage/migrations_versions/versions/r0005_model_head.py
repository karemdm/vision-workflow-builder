"""Add the output head kind of a model (``raw`` or ``end_to_end``) to the models table.

Revision ID: 0005
Revises: 0004
"""

import sqlalchemy as sa
from alembic import op

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Add ``models.head``; models imported before this revision are raw heads."""
    with op.batch_alter_table("models") as batch:
        batch.add_column(sa.Column("head", sa.String(16), nullable=False, server_default="raw"))
        batch.create_check_constraint("ck_models_head", "head IN ('raw', 'end_to_end')")


def downgrade() -> None:
    """Drop ``models.head`` (end-to-end models then read as raw ones: re-import them before upgrading)."""
    with op.batch_alter_table("models") as batch:
        batch.drop_constraint("ck_models_head", type_="check")
        batch.drop_column("head")
