"""Non-maximum suppression block: among overlapping boxes keep the most confident one.

Greedy NMS: take detections by descending score and drop every later one whose IoU with a kept
detection is above the threshold (an IoU exactly at the threshold is kept). Ties in score keep the
earlier detection. Boxes are compared in their own frame, so run it after Stitch when tiles overlap.
The greedy algorithm is the standard one; no code was copied from karemdm/activelabel or
karemdm/continuous-learning, which have no NMS.
"""

from collections.abc import Mapping

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.ports import Detection, DetectionsValue, PortKind, PortValueBase
from vision_workflow_builder.workflow.spec import (
    BlockCategory,
    BlockContext,
    BlockRef,
    BlockSpec,
    BlockType,
    PortSpec,
)


class NmsParams(BaseModel):
    """Parameters of the non-maximum suppression.

    Attributes:
        iou_threshold: Boxes overlapping a kept box by more than this IoU are dropped.
        class_agnostic: Compare boxes of different classes too; otherwise each class on its own.
    """

    model_config = ConfigDict(extra="forbid")
    iou_threshold: float = Field(default=0.5, ge=0.0, le=1.0)
    class_agnostic: bool = False


def suppress(items: tuple[Detection, ...], params: NmsParams) -> tuple[Detection, ...]:
    """Run greedy NMS.

    Args:
        items: Detections to thin out.
        params: Validated parameters.

    Returns:
        The kept detections in their input order.
    """
    order = sorted(range(len(items)), key=lambda index: -items[index].score)
    kept: list[int] = []
    for index in order:
        candidate = items[index]
        rivals = (
            items[other]
            for other in kept
            if params.class_agnostic or items[other].class_id == candidate.class_id
        )
        if all(candidate.box.iou(rival.box) <= params.iou_threshold for rival in rivals):
            kept.append(index)
    return tuple(items[index] for index in sorted(kept))


class Nms(BlockType[NmsParams]):
    """Removes duplicate detections of the same object."""

    spec = BlockSpec(
        BlockRef("nms", 1),
        BlockCategory.LOGIC,
        NmsParams,
        inputs=(PortSpec("detections", PortKind.DETECTIONS),),
        outputs=(PortSpec("detections", PortKind.DETECTIONS),),
    )

    def run(
        self, inputs: Mapping[str, PortValueBase], params: NmsParams, context: BlockContext
    ) -> Mapping[str, PortValueBase]:
        """Suppress overlapping detections.

        Args:
            inputs: The ``detections`` input.
            params: Validated parameters.
            context: Node id and the classes around it.

        Returns:
            The ``detections`` output.
        """
        found = inputs["detections"]
        assert isinstance(found, DetectionsValue)
        return {"detections": DetectionsValue(items=suppress(found.items, params))}
