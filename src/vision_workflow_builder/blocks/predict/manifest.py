"""Manifest of the Predict block (docs/design/13-slice1-contracts.md §5.2, §7.1).

Predict reads ``items`` and gives ``predictions``. Its optional ``model`` input is for a linked model
block (slice 2); in slice 1 the model comes from ``params.model_id``. It submits today's
``workflow.run`` activity (docs/design/13-slice1-contracts.md §4).
"""

from vision_workflow_builder.blocks.predict.params import PredictParams
from vision_workflow_builder.pipeline.contract import BlockI18n, BlockManifest, PipelineBlockCategory
from vision_workflow_builder.pipeline.ports import BlockPorts, PipelinePort, PipelinePortKind

MANIFEST = BlockManifest(
    type="predict",
    version=1,
    category=PipelineBlockCategory.INFERENCE,
    ports=BlockPorts(
        inputs=(
            PipelinePort("items", PipelinePortKind.ITEMS),
            PipelinePort("model", PipelinePortKind.MODEL, required=False),
        ),
        outputs=(PipelinePort("predictions", PipelinePortKind.PREDICTIONS),),
    ),
    params_model=PredictParams,
    i18n=BlockI18n(name="canvas.blocks.predict.name", description="canvas.blocks.predict.description"),
    summary_fields=("model_id", "graph"),
    activity_kinds=("workflow.run",),
)
"""The Predict block, version 1."""
