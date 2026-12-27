"""Tests for vision_workflow_builder.workers.blocks.text_queries."""

import numpy as np
import pytest
from PIL import Image

from vision_workflow_builder.workers.blocks.text_queries import (
    CLIP_MEAN,
    CLIP_STD,
    decode_queries,
    normalisation,
    query_columns,
    square_input,
    square_layout,
)
from vision_workflow_builder.workers.blocks.yolo import OutputLayoutError, to_frame


@pytest.mark.parametrize(
    ("metadata", "expected"),
    [
        ({}, (CLIP_MEAN, CLIP_STD)),
        ({"mean": "[0.5, 0.5, 0.5]", "std": "[0.25, 0.25, 0.25]"}, ((0.5,) * 3, (0.25,) * 3)),
        ({"mean": "[1, 2]", "std": "[0, 1, 1]"}, (CLIP_MEAN, CLIP_STD)),
    ],
)
def test_normalisation_defaults_to_clip(
    metadata: dict[str, str], expected: tuple[tuple[float, ...], tuple[float, ...]]
) -> None:
    """The metadata may set mean and std; unusable values (a zero std) fall back to CLIP's."""
    assert normalisation(metadata) == expected


def test_the_frame_is_scaled_to_the_square_at_the_top_left() -> None:
    """A 200 x 100 frame fills the top half of a 64 x 64 input; boxes map back exactly."""
    layout = square_layout(200, 100, 64)
    assert (layout.scaled_width, layout.scaled_height, layout.left, layout.top) == (64, 32, 0, 0)
    box = to_frame(np.asarray([16.0, 8.0, 32.0, 16.0], dtype=np.float32), layout, 200, 100)
    assert box is not None and box.as_tuple() == pytest.approx((50.0, 25.0, 100.0, 50.0))


def test_square_input_pads_in_grey_and_normalises() -> None:
    """Pixels are normalised; the padding is 0.5 before normalisation."""
    tensor, layout = square_input(Image.new("RGB", (200, 100), (255, 0, 0)), 64, (0.5,) * 3, (0.5,) * 3)
    assert tensor.shape == (1, 3, 64, 64) and tensor.dtype == np.float32
    assert tensor[0, :, 0, 0] == pytest.approx([1.0, -1.0, -1.0])
    assert tensor[0, :, 63, 63] == pytest.approx([0.0, 0.0, 0.0])
    assert layout.scaled_height == 32


def test_query_columns_follow_the_block_order() -> None:
    """Each prompt finds its vocabulary index by key; one unknown prompt gives ``None``."""
    assert query_columns(["Dog ", "cat"], ["cat", "dog", "bird"]) == [1, 0]
    assert query_columns(["cat", "horse"], ["cat", "dog"]) is None


LOGITS = np.asarray([[[2.0, -1.0, 0.0], [-3.0, 1.0, -2.0], [-5.0, -5.0, -5.0]]], dtype=np.float32)
BOXES = np.asarray([[[0.5, 0.5, 0.5, 0.25], [0.25, 0.25, 0.1, 0.1], [0.5, 0.5, 1.0, 1.0]]], dtype=np.float32)


def test_each_box_keeps_its_best_chosen_prompt() -> None:
    """Only the chosen columns score; labels are positions in the block; boxes are in input pixels."""
    found = decode_queries(LOGITS, BOXES, [1, 2], 3, 64, 0.3)
    assert found.labels.tolist() == [0, 1]
    assert found.scores.tolist() == pytest.approx([1 / (1 + np.exp(-1.0)), 0.5])
    assert found.boxes.ravel().tolist() == pytest.approx([12.8, 12.8, 19.2, 19.2, 16.0, 24.0, 48.0, 40.0])


def test_the_threshold_drops_weak_boxes() -> None:
    """A box whose best chosen prompt scores below the threshold is dropped."""
    found = decode_queries(LOGITS, BOXES, [0], 3, 64, 0.5)
    assert found.labels.tolist() == [0] and found.scores.tolist() == pytest.approx([1 / (1 + np.exp(-2.0))])


@pytest.mark.parametrize(
    ("logits", "boxes", "message"),
    [
        (LOGITS[:, :, :2], BOXES, r"'logits' \[1, 3, 2\] is not \[1, boxes, 3\]"),
        (LOGITS, BOXES[:, :, :3], r"'pred_boxes' \[1, 3, 3\] is not \[1, boxes, 4\]"),
        (LOGITS, BOXES[:, :2], "3 rows of logits but 2 boxes"),
        (np.full((1, 3, 3), np.nan, dtype=np.float32), BOXES, "not finite"),
    ],
)
def test_outputs_that_do_not_match_are_refused(logits: np.ndarray, boxes: np.ndarray, message: str) -> None:
    """Wrong shapes, mismatched rows and non-finite values are output layout errors."""
    with pytest.raises(OutputLayoutError, match=message):
        decode_queries(logits, boxes, [0], 3, 64, 0.1)
