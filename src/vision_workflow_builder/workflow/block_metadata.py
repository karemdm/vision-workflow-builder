"""Editor metadata of block types: icon, device and the i18n keys of name and help.

Kept apart from the block classes so the catalog can describe a block without touching its module.
A block type may override the defaults in ``OVERRIDES``; otherwise the icon comes from its category,
the device is ``cpu`` (``any`` for model blocks) and the i18n keys follow the block type name.
"""

from dataclasses import dataclass
from enum import StrEnum

from vision_workflow_builder.workflow.spec import BlockCategory, BlockSpec

KEY_PREFIX = "workflowEditor.blocks"
"""Prefix of the i18n keys of block names and help texts in the frontend locale files."""


class BlockDevice(StrEnum):
    """Compute device a block needs."""

    CPU = "cpu"
    GPU = "gpu"
    ANY = "any"


@dataclass(frozen=True)
class BlockMetadata:
    """What the editor shows about a block besides its ports and parameters.

    Attributes:
        name_key: i18n key of the block name.
        help_key: i18n key of the one-line purpose.
        icon: Icon name (lucide, kebab-case).
        device: Device the block runs on.
    """

    name_key: str
    help_key: str
    icon: str
    device: BlockDevice


@dataclass(frozen=True)
class MetadataOverride:
    """Per block type values that replace the defaults.

    Attributes:
        icon: Icon name, or ``None`` for the category default.
        device: Device, or ``None`` for the default.
    """

    icon: str | None = None
    device: BlockDevice | None = None


CATEGORY_ICONS: dict[BlockCategory, str] = {
    BlockCategory.INPUT: "image",
    BlockCategory.PREPROCESS: "crop",
    BlockCategory.MODEL: "scan-search",
    BlockCategory.LOGIC: "git-branch",
    BlockCategory.REGIONS: "square-dashed",
    BlockCategory.VIDEO: "film",
    BlockCategory.OUTPUT: "file-output",
}
"""Default icon of each category."""

OVERRIDES: dict[str, MetadataOverride] = {
    "input": MetadataOverride(icon="image"),
    "class_filter": MetadataOverride(icon="filter"),
    "score_size_filter": MetadataOverride(icon="sliders-horizontal"),
    "nms": MetadataOverride(icon="layers"),
    "crop": MetadataOverride(icon="crop"),
    "attach_labels": MetadataOverride(icon="tags"),
    "slice": MetadataOverride(icon="grid-3x3"),
    "stitch": MetadataOverride(icon="combine"),
    "condition": MetadataOverride(icon="split"),
    "output": MetadataOverride(icon="file-output"),
    "detect": MetadataOverride(icon="scan-search", device=BlockDevice.CPU),
    "classify": MetadataOverride(icon="tag", device=BlockDevice.CPU),
    "segment_semantic": MetadataOverride(icon="paint-bucket", device=BlockDevice.CPU),
    "zero_shot_detect": MetadataOverride(icon="text-search", device=BlockDevice.CPU),
}
"""Overrides keyed by block type name."""


def metadata_for(spec: BlockSpec) -> BlockMetadata:  # type: ignore[type-arg]
    """Build the editor metadata of a block.

    Args:
        spec: The block specification.

    Returns:
        Its i18n keys, icon and device.
    """
    override = OVERRIDES.get(spec.ref.type, MetadataOverride())
    default_device = BlockDevice.ANY if spec.category is BlockCategory.MODEL else BlockDevice.CPU
    return BlockMetadata(
        name_key=f"{KEY_PREFIX}.{spec.ref.type}.name",
        help_key=f"{KEY_PREFIX}.{spec.ref.type}.help",
        icon=override.icon or CATEGORY_ICONS[spec.category],
        device=override.device or default_device,
    )
