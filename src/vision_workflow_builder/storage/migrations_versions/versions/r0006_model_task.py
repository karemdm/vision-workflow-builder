"""Allow classification models: the ``classification`` task and the ``class_scores`` head.

Revision ID: 0006
Revises: 0005
"""

from alembic import op

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None


def replace_checks(task: str, head: str) -> None:
    """Replace the task and head check constraints of ``models``.

    Args:
        task: SQL condition on ``task``.
        head: SQL condition on ``head``.
    """
    with op.batch_alter_table("models") as batch:
        batch.drop_constraint("ck_models_task", type_="check")
        batch.drop_constraint("ck_models_head", type_="check")
        batch.create_check_constraint("ck_models_task", task)
        batch.create_check_constraint("ck_models_head", head)


def upgrade() -> None:
    """Accept ``classification`` models with a ``class_scores`` head."""
    replace_checks("task IN ('detection', 'classification')", "head IN ('raw', 'end_to_end', 'class_scores')")


def downgrade() -> None:
    """Delete the classification models, then accept detection models only again."""
    op.execute("DELETE FROM models WHERE task <> 'detection' OR head = 'class_scores'")
    replace_checks("task IN ('detection')", "head IN ('raw', 'end_to_end')")
