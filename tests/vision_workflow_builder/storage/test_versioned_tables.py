"""Tests for vision_workflow_builder.storage.versioned_tables."""

import pytest
from sqlalchemy import Table

from vision_workflow_builder.storage.pipeline_tables import PipelineVersion
from vision_workflow_builder.storage.workflow_tables import WorkflowVersion


@pytest.mark.parametrize("model", [WorkflowVersion, PipelineVersion], ids=["workflow", "pipeline"])
def test_each_table_gets_its_own_index_check_and_foreign_key(model: type) -> None:
    """The mixin names the unique index and the number check after each table and cascades projects."""
    table: Table = model.__table__
    assert {index.name for index in table.indexes} == {f"uq_{table.name}_project_id_number"}
    assert f"ck_{table.name}_number" in {constraint.name for constraint in table.constraints}
    (foreign_key,) = table.foreign_keys
    assert (foreign_key.target_fullname, foreign_key.ondelete) == ("projects.id", "CASCADE")
    assert [column.name for column in table.columns] == [
        "id",
        "project_id",
        "number",
        "document",
        "content_hash",
        "note",
        "created_at",
    ]
