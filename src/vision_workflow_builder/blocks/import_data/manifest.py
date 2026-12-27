"""Manifest of the Import block (docs/design/13-slice1-contracts.md §5.1, §7.1).

Import has no input and one ``items`` output. In slice 1 it submits today's ``data.import`` activity
(docs/design/13-slice1-contracts.md §4).
"""

from vision_workflow_builder.blocks.import_data.params import ImportParams
from vision_workflow_builder.pipeline.contract import BlockI18n, BlockManifest, PipelineBlockCategory
from vision_workflow_builder.pipeline.ports import BlockPorts, PipelinePort, PipelinePortKind

MANIFEST = BlockManifest(
    type="import_data",
    version=1,
    category=PipelineBlockCategory.DATA,
    ports=BlockPorts(outputs=(PipelinePort("items", PipelinePortKind.ITEMS),)),
    params_model=ImportParams,
    i18n=BlockI18n(
        name="canvas.blocks.import_data.name", description="canvas.blocks.import_data.description"
    ),
    summary_fields=("source_path",),
    suggested_next=("predict",),
    activity_kinds=("data.import",),
)
"""The Import block, version 1."""
