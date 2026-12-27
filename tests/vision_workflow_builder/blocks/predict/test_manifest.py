"""Tests for vision_workflow_builder.blocks.predict.manifest."""

from vision_workflow_builder.activities.kinds import WORKFLOW_RUN_KIND
from vision_workflow_builder.blocks.predict.manifest import MANIFEST
from vision_workflow_builder.blocks.predict.params import PredictParams
from vision_workflow_builder.pipeline.contract import PipelineBlockCategory
from vision_workflow_builder.pipeline.ports import PipelinePort, PipelinePortKind

Kind = PipelinePortKind


def test_predict_reads_items_and_gives_predictions() -> None:
    """Predict needs items, takes an optional model link, gives predictions and runs today's graph run."""
    assert MANIFEST.ref == "predict@1"
    assert MANIFEST.category is PipelineBlockCategory.INFERENCE
    assert MANIFEST.ports.inputs == (
        PipelinePort("items", Kind.ITEMS),
        PipelinePort("model", Kind.MODEL, required=False),
    )
    assert MANIFEST.ports.outputs == (PipelinePort("predictions", Kind.PREDICTIONS),)
    assert MANIFEST.params_model is PredictParams
    assert MANIFEST.activity_kinds == (WORKFLOW_RUN_KIND,)
    assert not MANIFEST.human
