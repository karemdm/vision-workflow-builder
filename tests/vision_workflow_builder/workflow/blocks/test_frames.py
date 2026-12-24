"""Tests for vision_workflow_builder.workflow.blocks.frames."""

from tests.fixtures.workflow.detections import det

from vision_workflow_builder.workflow.blocks.frames import original_boxes, share_one_frame
from vision_workflow_builder.workflow.geometry import Box, TransformChain, crop_step


def test_original_boxes_map_each_frame_back_and_keep_plain_boxes() -> None:
    """Boxes without a transform are returned as they are; tile boxes are shifted back (two share a chain)."""
    tile = TransformChain((crop_step(100, 50),))
    first = det((0, 0, 10, 10)).model_copy(update={"transform": tile})
    second = det((5, 5, 8, 8)).model_copy(update={"transform": tile})
    plain = det((1, 2, 3, 4))
    assert original_boxes([first, plain, second]) == [
        Box(100, 50, 110, 60),
        Box(1, 2, 3, 4),
        Box(105, 55, 108, 58),
    ]
    assert original_boxes([]) == []


def test_share_one_frame() -> None:
    """Equal transforms (or no detections) share a frame; different ones do not."""
    tile = TransformChain((crop_step(1, 1),))
    moved = det().model_copy(update={"transform": tile})
    assert share_one_frame([])
    assert share_one_frame([moved, det((1, 1, 2, 2)).model_copy(update={"transform": tile})])
    assert not share_one_frame([moved, det()])
