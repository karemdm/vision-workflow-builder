"""Score, size and area filter block: drop weak, tiny or huge detections.

Sizes are measured in pixels of the original image by default (``measure_in: original``), so the
same object passes or fails the same way before and after Stitch; ``box`` measures in the frame of
each detection's box (a tile frame before Stitch). Degenerate boxes (zero width or height) are
dropped unless ``drop_empty`` is off.
"""

from collections.abc import Mapping
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks.frames import original_boxes
from vision_workflow_builder.workflow.errors import ValidationIssue, WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import Box
from vision_workflow_builder.workflow.ports import Detection, DetectionsValue, PortKind, PortValueBase
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)


class MeasureIn(StrEnum):
    """The frame in which width, height and area are measured."""

    BOX = "box"
    ORIGINAL = "original"


class ScoreSizeFilterParams(BaseModel):
    """Parameters of the score, size and area filter; every bound is inclusive.

    Attributes:
        min_score: Lowest score kept.
        min_width: Narrowest box kept.
        max_width: Widest box kept; ``None`` for no limit.
        min_height: Shortest box kept.
        max_height: Tallest box kept; ``None`` for no limit.
        min_area: Smallest box area kept.
        max_area: Largest box area kept; ``None`` for no limit.
        measure_in: ``original`` measures width, height and area in pixels of the original image
            (the box mapped back through its transform); ``box`` measures in the box's own frame.
        drop_empty: Drop boxes with zero width or height, which carry no object; on by default so
            the all-default filter does not pass degenerate boxes. Turn it off to keep them.
    """

    model_config = ConfigDict(extra="forbid")
    min_score: float = Field(default=0.0, ge=0.0, le=1.0)
    min_width: float = Field(default=0.0, ge=0.0)
    max_width: float | None = Field(default=None, ge=0.0)
    min_height: float = Field(default=0.0, ge=0.0)
    max_height: float | None = Field(default=None, ge=0.0)
    min_area: float = Field(default=0.0, ge=0.0)
    max_area: float | None = Field(default=None, ge=0.0)
    measure_in: MeasureIn = MeasureIn.ORIGINAL
    drop_empty: bool = True


def within(value: float, low: float, high: float | None) -> bool:
    """Tell whether a value lies in an inclusive range with an optional upper bound.

    Args:
        value: Value to test.
        low: Lower bound.
        high: Upper bound, or ``None`` for none.

    Returns:
        ``True`` when ``low <= value <= high``.
    """
    return value >= low and (high is None or value <= high)


def passes(item: Detection, box: Box, params: ScoreSizeFilterParams) -> bool:
    """Tell whether a detection satisfies every bound.

    Args:
        item: Detection to test (its score is used).
        box: The detection's box in the frame chosen by ``measure_in``.
        params: Validated parameters.

    Returns:
        ``True`` when the detection is kept.
    """
    return (
        item.score >= params.min_score
        and not (params.drop_empty and (box.width == 0.0 or box.height == 0.0))
        and within(box.width, params.min_width, params.max_width)
        and within(box.height, params.min_height, params.max_height)
        and within(box.area, params.min_area, params.max_area)
    )


class ScoreSizeFilter(BlockType[ScoreSizeFilterParams]):
    """Keeps the detections with enough score and a box of the allowed size and area."""

    spec = BlockSpec(
        BlockRef("score_size_filter", 1),
        BlockCategory.LOGIC,
        ScoreSizeFilterParams,
        inputs=(PortSpec("detections", PortKind.DETECTIONS),),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
    )

    def validate(self, params: ScoreSizeFilterParams, context: BlockContext) -> list[ValidationIssue]:
        """Refuse a minimum above its maximum.

        Args:
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            One issue per inverted range.
        """
        ranges = (
            ("width", params.min_width, params.max_width),
            ("height", params.min_height, params.max_height),
            ("area", params.min_area, params.max_area),
        )
        return [
            ValidationIssue(
                WorkflowErrorCode.BLOCK_RULE,
                f"min_{name} is above max_{name}",
                port="detections",
                param=f"min_{name}",
                rule="min_le_max",
            )
            for name, low, high in ranges
            if high is not None and low > high
        ]

    def run(
        self, inputs: Mapping[str, PortValueBase], params: ScoreSizeFilterParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Filter the detections, keeping their order.

        Args:
            inputs: The ``detections`` input.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The ``detections`` output.
        """
        found = inputs["detections"]
        assert isinstance(found, DetectionsValue)
        if params.measure_in is MeasureIn.ORIGINAL:
            boxes = original_boxes(found.items)
        else:
            boxes = [item.box for item in found.items]
        kept = tuple(item for item, box in zip(found.items, boxes, strict=True) if passes(item, box, params))
        return {"detections": DetectionsValue(items=kept)}
