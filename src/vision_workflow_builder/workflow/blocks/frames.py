"""Helpers that put detections of different frames (tiles, resized images) in one frame."""

from collections.abc import Sequence

from vision_workflow_builder.workflow.geometry import Affine, Box, TransformChain, map_box
from vision_workflow_builder.workflow.ports import Detection


def original_boxes(items: Sequence[Detection]) -> list[Box]:
    """Return every detection's box in the original image (not clipped).

    The matrix back to the original image is computed once per distinct transform chain, so a
    thousand boxes of one tile cost one matrix inversion. An axis-aligned box mapped through a
    rotation becomes the bounding box of its rotated corners.

    Args:
        items: Detections, each with its own ``transform``.

    Returns:
        One box per detection, in the same order.
    """
    matrices: dict[TransformChain, Affine] = {}
    boxes: list[Box] = []
    for item in items:
        if not item.transform.steps:
            boxes.append(item.box)
            continue
        matrix = matrices.get(item.transform)
        if matrix is None:
            matrix = matrices[item.transform] = item.transform.to_original()
        boxes.append(map_box(matrix, item.box))
    return boxes


def share_one_frame(items: Sequence[Detection]) -> bool:
    """Tell whether every detection is expressed in the same frame.

    Args:
        items: Detections to compare.

    Returns:
        ``True`` when all transforms are equal (also for none or one detection).
    """
    return all(item.transform == items[0].transform for item in items)
