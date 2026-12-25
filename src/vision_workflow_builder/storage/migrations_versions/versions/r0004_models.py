"""Create the models table (imported model files and their versions).

Revision ID: 0004
Revises: 0003
"""

import sqlalchemy as sa
from alembic import op

from vision_workflow_builder.storage.base import UtcDateTime

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def upgrade() -> None:
    """Create ``models`` with a unique version and the indexes of its sort keys."""
    op.create_table(
        "models",
        sa.Column("id", sa.String(64), nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("version", sa.String(64), nullable=False),
        sa.Column("task", sa.String(32), nullable=False),
        sa.Column("format", sa.String(16), nullable=False),
        sa.Column("input_width", sa.Integer(), nullable=False),
        sa.Column("input_height", sa.Integer(), nullable=False),
        sa.Column("class_names", sa.JSON(), nullable=False),
        sa.Column("size_bytes", sa.BigInteger(), nullable=False),
        sa.Column("created_at", UtcDateTime(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_models"),
        sa.CheckConstraint("task IN ('detection')", name="ck_models_task"),
        sa.CheckConstraint("format IN ('onnx')", name="ck_models_format"),
        sa.CheckConstraint("input_width > 0 AND input_height > 0", name="ck_models_input_size"),
    )
    op.create_index("uq_models_version", "models", ["version"], unique=True)
    op.create_index("ix_models_name_id", "models", ["name", "id"])
    op.create_index("ix_models_created_at_id", "models", ["created_at", "id"])


def downgrade() -> None:
    """Drop ``models``."""
    op.drop_index("ix_models_created_at_id", table_name="models")
    op.drop_index("ix_models_name_id", table_name="models")
    op.drop_index("uq_models_version", table_name="models")
    op.drop_table("models")
