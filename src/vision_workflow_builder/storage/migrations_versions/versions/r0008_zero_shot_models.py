"""Allow zero-shot detection models: the ``zero_shot_detection`` task and the ``text_queries`` head.

Revision ID: 0008
Revises: 0007
"""

from alembic import op

revision = "0008"
down_revision = "0007"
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
    """Accept ``zero_shot_detection`` models with a ``text_queries`` head."""
    replace_checks(
        "task IN ('detection', 'classification', 'semantic_segmentation', 'zero_shot_detection')",
        "head IN ('raw', 'end_to_end', 'class_scores', 'class_map', 'text_queries')",
    )


def downgrade() -> None:
    """Delete the zero-shot detection models, then accept the tasks and heads of 0007 again."""
    op.execute("DELETE FROM models WHERE task = 'zero_shot_detection' OR head = 'text_queries'")
    replace_checks(
        "task IN ('detection', 'classification', 'semantic_segmentation')",
        "head IN ('raw', 'end_to_end', 'class_scores', 'class_map')",
    )
