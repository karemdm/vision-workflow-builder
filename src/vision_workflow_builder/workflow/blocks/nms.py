"""Non-maximum suppression block: among overlapping boxes keep the most confident one.

Greedy NMS: take detections by descending score and drop every later one whose IoU with a kept
detection is above the threshold (an IoU exactly at the threshold is kept). Ties in score are broken
by the box coordinates (``x0, y0, x1, y1``) and then the class, so the result does not depend on the
input order; fully identical detections keep the earlier one. Detections that share one frame are
compared in that frame; when they come from different frames (tiles before Stitch) every box is
first mapped to the original image, so the IoU is always measured in one frame. Overlap is computed
on plain floats, per class unless agnostic, through a uniform grid of the kept boxes so a box meets
only its neighbours; the result equals ``Box.iou`` exactly.
The greedy algorithm is the standard one; no code was copied from karemdm/activelabel or
karemdm/continuous-learning, which have no NMS.
"""

import math
from collections.abc import Mapping

from pydantic import BaseModel, ConfigDict, Field

from vision_workflow_builder.workflow.blocks.frames import original_boxes, share_one_frame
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


class NmsParams(BaseModel):
    """Parameters of the non-maximum suppression.

    Attributes:
        iou_threshold: Boxes overlapping a kept box by more than this IoU are dropped.
        class_agnostic: Compare boxes of different classes too; otherwise each class on its own.
    """

    model_config = ConfigDict(extra="forbid")
    iou_threshold: float = Field(default=0.5, ge=0.0, le=1.0)
    class_agnostic: bool = False


Rect = tuple[float, float, float, float, float]
MAX_CELLS = 64


def rect_of(box: Box) -> Rect:
    """Flatten a box into ``(x0, y0, x1, y1, area)`` floats.

    Args:
        box: Box to flatten.

    Returns:
        The edges and the area (computed as ``Box.area`` does).
    """
    return (box.x0, box.y0, box.x1, box.y1, box.area)


def overlaps_more(candidate: Rect, rival: Rect, threshold: float) -> bool:
    """Tell whether the IoU of two rectangles is above a threshold, without allocating.

    Args:
        candidate: First rectangle.
        rival: Second rectangle.
        threshold: IoU limit.

    Returns:
        ``True`` when ``IoU > threshold`` (the same value ``Box.iou`` gives).
    """
    left = max(candidate[0], rival[0])
    right = min(candidate[2], rival[2])
    if right <= left:
        return False
    top = max(candidate[1], rival[1])
    bottom = min(candidate[3], rival[3])
    if bottom <= top:
        return False
    inter = (right - left) * (bottom - top)
    return inter / (candidate[4] + rival[4] - inter) > threshold


def tie_key(item: Detection, rect: Rect) -> tuple[float, float, float, float, float, str]:
    """Order detections by descending score, then by box coordinates and class.

    Equal scores are broken by the box (in the frame NMS compares in) and the class, so the kept
    set does not depend on the order the detections arrived in (which can follow upstream hashes).
    Detections that are identical in all of these keep their input order (the sort is stable).

    Args:
        item: A detection.
        rect: Its rectangle in the comparison frame.

    Returns:
        The sort key.
    """
    return (-item.score, rect[0], rect[1], rect[2], rect[3], item.class_id)


def cell_size(rects: list[Rect]) -> float:
    """Pick the side of the grid cells from the mean box side.

    Args:
        rects: Every rectangle of the call.

    Returns:
        A positive cell side.
    """
    if not rects:
        return 1.0
    total = sum((rect[2] - rect[0]) + (rect[3] - rect[1]) for rect in rects)
    return max(total / (2 * len(rects)), 1e-6)


def cells_of(rect: Rect, size: float) -> list[tuple[int, int]] | None:
    """List the grid cells a rectangle touches.

    Args:
        rect: Rectangle to place.
        size: Cell side.

    Returns:
        The ``(column, row)`` cells, or ``None`` when it would touch more than ``MAX_CELLS``.
    """
    col0, col1 = math.floor(rect[0] / size), math.floor(rect[2] / size)
    row0, row1 = math.floor(rect[1] / size), math.floor(rect[3] / size)
    if (col1 - col0 + 1) * (row1 - row0 + 1) > MAX_CELLS:
        return None
    return [(col, row) for col in range(col0, col1 + 1) for row in range(row0, row1 + 1)]


class KeptBoxes:
    """The boxes kept so far in one group, indexed on a grid so a query meets only its neighbours."""

    def __init__(self, size: float) -> None:
        """Create an empty index.

        Args:
            size: Grid cell side.
        """
        self.size = size
        self.cells: dict[tuple[int, int], list[Rect]] = {}
        self.huge: list[Rect] = []

    def add(self, rect: Rect) -> None:
        """Index a kept rectangle (very large ones go to a list checked by every query).

        Args:
            rect: Rectangle to keep.
        """
        cells = cells_of(rect, self.size)
        if cells is None:
            self.huge.append(rect)
            return
        for cell in cells:
            self.cells.setdefault(cell, []).append(rect)

    def suppresses(self, rect: Rect, threshold: float) -> bool:
        """Tell whether any kept rectangle overlaps this one by more than the threshold.

        Only rectangles sharing a cell can overlap, so the others are never looked at.

        Args:
            rect: Candidate rectangle.
            threshold: IoU limit.

        Returns:
            ``True`` when the candidate must be dropped.
        """
        if any(overlaps_more(rect, rival, threshold) for rival in self.huge):
            return True
        cells = cells_of(rect, self.size)
        if cells is None:
            return any(
                overlaps_more(rect, rival, threshold) for bucket in self.cells.values() for rival in bucket
            )
        return any(
            overlaps_more(rect, rival, threshold) for cell in cells for rival in self.cells.get(cell, ())
        )


def suppress(items: tuple[Detection, ...], params: NmsParams) -> tuple[Detection, ...]:
    """Run greedy NMS.

    Args:
        items: Detections to thin out.
        params: Validated parameters.

    Returns:
        The kept detections in their input order.
    """
    boxes = [item.box for item in items] if share_one_frame(items) else original_boxes(items)
    rects = [rect_of(box) for box in boxes]
    size = cell_size(rects)
    order = sorted(range(len(items)), key=lambda index: tie_key(items[index], rects[index]))
    kept_by_group: dict[str | None, KeptBoxes] = {}
    kept: list[int] = []
    for index in order:
        group = None if params.class_agnostic else items[index].class_id
        rivals = kept_by_group.setdefault(group, KeptBoxes(size))
        if not rivals.suppresses(rects[index], params.iou_threshold):
            rivals.add(rects[index])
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
