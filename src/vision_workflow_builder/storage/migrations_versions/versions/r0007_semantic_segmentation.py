"""Allow semantic segmentation models: the ``semantic_segmentation`` task and the ``class_map`` head.

Revision ID: 0007
Revises: 0006
"""

from alembic import op

revision = "0007"
down_revision = "0006"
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
    """Accept ``semantic_segmentation`` models with a ``class_map`` head."""
    replace_checks(
        "task IN ('detection', 'classification', 'semantic_segmentation')",
        "head IN ('raw', 'end_to_end', 'class_scores', 'class_map')",
    )


def downgrade() -> None:
    """Delete the segmentation models, then accept detection and classification models only again."""
    op.execute("DELETE FROM models WHERE task = 'semantic_segmentation' OR head = 'class_map'")
    replace_checks("task IN ('detection', 'classification')", "head IN ('raw', 'end_to_end', 'class_scores')")
