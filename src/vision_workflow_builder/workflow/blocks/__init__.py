"""Built-in block types and the registry that holds them."""

from vision_workflow_builder.workflow.blocks.attach_labels import AttachLabels
from vision_workflow_builder.workflow.blocks.class_filter import ClassFilter
from vision_workflow_builder.workflow.blocks.crop import Crop
from vision_workflow_builder.workflow.blocks.nms import Nms
from vision_workflow_builder.workflow.blocks.score_size_filter import ScoreSizeFilter
from vision_workflow_builder.workflow.registry import BlockRegistry

__all__ = ["AttachLabels", "ClassFilter", "Crop", "Nms", "ScoreSizeFilter", "builtin_registry"]


def builtin_registry() -> BlockRegistry:
    """Build a registry with every built-in block type.

    Returns:
        A new registry (callers may register more blocks into it).
    """
    return BlockRegistry([ClassFilter(), ScoreSizeFilter(), Nms(), Crop(), AttachLabels()])
