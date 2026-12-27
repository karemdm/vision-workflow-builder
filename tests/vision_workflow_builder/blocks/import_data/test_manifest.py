"""Tests for vision_workflow_builder.blocks.import_data.manifest."""

from vision_workflow_builder.activities.kinds import DATA_IMPORT_KIND
from vision_workflow_builder.blocks.import_data.manifest import MANIFEST
from vision_workflow_builder.blocks.import_data.params import ImportParams
from vision_workflow_builder.pipeline.contract import PipelineBlockCategory
from vision_workflow_builder.pipeline.ports import PipelinePort, PipelinePortKind


def test_import_is_a_data_block_with_one_items_output() -> None:
    """Import has no input, gives items, submits today's import activity and suggests Predict."""
    assert MANIFEST.ref == "import_data@1"
    assert MANIFEST.category is PipelineBlockCategory.DATA
    assert MANIFEST.ports.inputs == ()
    assert MANIFEST.ports.outputs == (PipelinePort("items", PipelinePortKind.ITEMS),)
    assert MANIFEST.params_model is ImportParams
    assert MANIFEST.activity_kinds == (DATA_IMPORT_KIND,)
    assert MANIFEST.suggested_next == ("predict",)
    assert not MANIFEST.human
