"""Built-in block types and the registry that holds them."""

from vision_workflow_builder.workflow.blocks.attach_labels import AttachLabels
from vision_workflow_builder.workflow.blocks.class_filter import ClassFilter
from vision_workflow_builder.workflow.blocks.classify import Classify
from vision_workflow_builder.workflow.blocks.condition import Condition
from vision_workflow_builder.workflow.blocks.crop import Crop
from vision_workflow_builder.workflow.blocks.detect import Detect
from vision_workflow_builder.workflow.blocks.input import Input
from vision_workflow_builder.workflow.blocks.nms import Nms
from vision_workflow_builder.workflow.blocks.output import Output
from vision_workflow_builder.workflow.blocks.score_size_filter import ScoreSizeFilter
from vision_workflow_builder.workflow.blocks.segment_semantic import SegmentSemantic
from vision_workflow_builder.workflow.blocks.slice import Slice
from vision_workflow_builder.workflow.blocks.stitch import Stitch
from vision_workflow_builder.workflow.blocks.zero_shot_detect import ZeroShotDetect
from vision_workflow_builder.workflow.registry import BlockRegistry

__all__ = [
    "AttachLabels",
    "ClassFilter",
    "Classify",
    "Condition",
    "Crop",
    "Detect",
    "Input",
    "Nms",
    "Output",
    "ScoreSizeFilter",
    "SegmentSemantic",
    "Slice",
    "Stitch",
    "ZeroShotDetect",
    "builtin_registry",
]


def builtin_registry() -> BlockRegistry:
    """Build a registry with every built-in block type.

    Returns:
        A new registry (callers may register more blocks into it).
    """
    registry = BlockRegistry(
        [
            Input(),
            ClassFilter(),
            ScoreSizeFilter(),
            Nms(),
            Crop(),
            AttachLabels(),
            Slice(),
            Stitch(),
            Condition(),
            Output(),
        ]
    )
    registry.register(Detect())
    registry.register(Classify())
    registry.register(SegmentSemantic())
    registry.register(ZeroShotDetect())
    return registry
