"""Tests for vision_workflow_builder.workers.blocks.yolo."""

import numpy as np
import pytest
from PIL import Image

from vision_workflow_builder.workers.blocks import yolo
from vision_workflow_builder.workers.blocks.yolo import (
    FILL,
    Candidates,
    OutputLayoutError,
    anchor_rows,
    corners_of,
    decode,
    decode_end_to_end,
    iou_with,
    keep_labels,
    letterbox,
    suppress,
    survivors,
    to_frame,
)
from vision_workflow_builder.workflow.geometry import Box, letterbox_layout


def raw_head(anchors: list[tuple[float, ...]], class_count: int) -> np.ndarray:
    """Build a channels-first YOLO head.

    Args:
        anchors: One ``(cx, cy, w, h, *class scores)`` per anchor.
        class_count: Number of classes.

    Returns:
        The ``(1, 4 + classes, anchors)`` array.
    """
    rows = np.asarray(anchors, dtype=np.float32).reshape(len(anchors), 4 + class_count)
    return rows.T[None]


def candidates(
    boxes: list[tuple[float, float, float, float]], scores: list[float], labels: list[int]
) -> Candidates:
    """Build candidates from plain lists.

    Args:
        boxes: Corners per candidate.
        scores: Score per candidate.
        labels: Class index per candidate.

    Returns:
        The candidates.
    """
    return Candidates(
        boxes=np.asarray(boxes, dtype=np.float32).reshape(len(boxes), 4),
        scores=np.asarray(scores, dtype=np.float32),
        labels=np.asarray(labels, dtype=np.int64),
    )


def test_letterbox_pads_with_grey_and_scales_to_unit_range() -> None:
    """A wide white image is resized into the middle band; the bands above and below are the fill."""
    tensor, layout = letterbox(Image.new("RGB", (200, 100), (255, 255, 255)), 64, 64)
    assert tensor.shape == (1, 3, 64, 64) and tensor.dtype == np.float32 and tensor.flags.c_contiguous
    assert (layout.scaled_width, layout.scaled_height, layout.left, layout.top) == (64, 32, 0, 16)
    assert np.allclose(tensor[0, :, :16], FILL / 255.0) and np.allclose(tensor[0, :, 48:], FILL / 255.0)
    assert np.allclose(tensor[0, :, 16:48], 1.0)


def test_corners_of_centred_boxes() -> None:
    """Centre, width and height become corners."""
    assert corners_of(np.asarray([[10, 20, 4, 6]], dtype=np.float32)).tolist() == [[8, 17, 12, 23]]


@pytest.mark.parametrize("channels_last", [False, True])
def test_anchor_rows_accepts_both_layouts(channels_last: bool) -> None:
    """``(1, 4 + nc, n)`` and ``(1, n, 4 + nc)`` give the same rows."""
    head = raw_head([(1, 2, 3, 4, 0.5, 0.1), (5, 6, 7, 8, 0.2, 0.9), (9, 9, 9, 9, 0, 0)], 2)
    output = head.transpose(0, 2, 1) if channels_last else head
    assert anchor_rows(output, 2).tolist() == head[0].T.tolist()


@pytest.mark.parametrize("shape", [(1, 7, 3), (2, 6, 3), (6, 3)])
def test_anchor_rows_refuses_other_heads(shape: tuple[int, ...]) -> None:
    """A head without ``4 + classes`` values, a batch above one or a wrong rank is refused."""
    with pytest.raises(OutputLayoutError, match="not a YOLO detection head with 2 classes"):
        anchor_rows(np.zeros(shape, dtype=np.float32), 2)


def test_decode_keeps_scores_above_the_threshold_best_first() -> None:
    """The best class of each anchor wins; anchors under the threshold are dropped."""
    head = raw_head([(10, 10, 4, 4, 0.3, 0.6), (20, 20, 2, 2, 0.95, 0.1), (5, 5, 2, 2, 0.1, 0.2)], 2)
    found = decode(head, 2, 0.5)
    assert found.scores.tolist() == pytest.approx([0.95, 0.6])
    assert found.labels.tolist() == [0, 1]
    assert found.boxes.tolist() == [[19, 19, 21, 21], [8, 8, 12, 12]]


def test_decode_without_classes_and_the_candidate_cap(monkeypatch: pytest.MonkeyPatch) -> None:
    """A head with no class rows has no candidates above a positive threshold; the cap keeps the best."""
    assert len(decode(np.zeros((1, 4, 3), dtype=np.float32), 0, 0.1).scores) == 0
    monkeypatch.setattr(yolo, "MAX_CANDIDATES", 1)
    head = raw_head([(10, 10, 4, 4, 0.6), (20, 20, 2, 2, 0.9)], 1)
    assert decode(head, 1, 0.0).scores.tolist() == pytest.approx([0.9])


def test_iou_with_handles_disjoint_and_empty_boxes() -> None:
    """Half overlap, no overlap and empty boxes."""
    others = np.asarray([[5, 0, 15, 10], [20, 20, 30, 30], [0, 0, 0, 0]], dtype=np.float32)
    assert iou_with(np.asarray([0, 0, 10, 10], dtype=np.float32), others).tolist() == pytest.approx(
        [1 / 3, 0.0, 0.0]
    )
    assert iou_with(np.zeros(4, dtype=np.float32), others[2:]).tolist() == [0.0]


def test_suppress_works_per_class_and_respects_the_limit() -> None:
    """Overlapping boxes of one class keep the best; another class survives; ties keep the lower index."""
    found = candidates(
        [(0, 0, 10, 10), (0, 0, 10, 10), (1, 0, 11, 10), (0, 0, 10, 10), (50, 50, 60, 60)],
        [0.8, 0.9, 0.8, 0.7, 0.8],
        [0, 0, 0, 1, 0],
    )
    assert suppress(found, 0.5, 10) == [1, 4, 3]
    assert suppress(found, 1.0, 10) == [1, 0, 2, 4, 3]
    assert suppress(found, 0.5, 2) == [1, 4]
    assert suppress(candidates([], [], []), 0.5, 10) == []


def test_keep_labels_drops_other_classes_and_keeps_the_order() -> None:
    """Only the allowed model classes stay, so a limit counts what is kept."""
    found = candidates([(0, 0, 1, 1), (2, 2, 3, 3), (4, 4, 5, 5)], [0.9, 0.8, 0.7], [0, 1, 0])
    kept = keep_labels(found, [1])
    assert kept.labels.tolist() == [1] and kept.scores.tolist() == pytest.approx([0.8])
    assert keep_labels(found, []).labels.tolist() == []
    assert keep_labels(found, [0, 1]).labels.tolist() == [0, 1, 0]


def test_to_frame_maps_back_and_drops_unusable_boxes() -> None:
    """A canvas box maps to the original image; non-finite, inverted and outside boxes give ``None``."""
    layout = letterbox_layout(200, 100, 64, 64)
    box = to_frame(np.asarray([16, 24, 48, 40], dtype=np.float32), layout, 200, 100)
    assert box is not None and box.as_tuple() == pytest.approx((50, 25, 150, 75))
    assert to_frame(np.asarray([0, 0, 64, 64], dtype=np.float32), layout, 200, 100) == Box(0, 0, 200, 100)
    for corners in ([np.nan, 0, 1, 1], [5, 5, 5, 9], [0, 0, 64, 10]):
        assert to_frame(np.asarray(corners, dtype=np.float32), layout, 200, 100) is None


def test_decode_end_to_end_reads_corner_rows_above_the_threshold_best_first() -> None:
    """Rows are x1, y1, x2, y2, score, class; padding rows with score 0 and low scores are dropped."""
    head = np.asarray(
        [[[1, 2, 3, 4, 0.6, 1], [5, 6, 7, 8, 0.95, 0], [9, 9, 9, 9, 0.2, 0], [0, 0, 0, 0, 0, 0]]],
        dtype=np.float32,
    )
    found = decode_end_to_end(head, 2, 0.5)
    assert found.scores.tolist() == pytest.approx([0.95, 0.6])
    assert found.labels.tolist() == [0, 1]
    assert found.boxes.tolist() == [[5, 6, 7, 8], [1, 2, 3, 4]]


def test_decode_end_to_end_caps_the_candidates(monkeypatch: pytest.MonkeyPatch) -> None:
    """A head with only padding rows has no candidates; the cap keeps the best ones."""
    assert len(decode_end_to_end(np.zeros((1, 4, 6), dtype=np.float32), 2, 0.5).scores) == 0
    monkeypatch.setattr(yolo, "MAX_CANDIDATES", 1)
    head = np.asarray([[[1, 2, 3, 4, 0.6, 0], [5, 6, 7, 8, 0.9, 0]]], dtype=np.float32)
    assert decode_end_to_end(head, 1, 0.0).scores.tolist() == pytest.approx([0.9])


@pytest.mark.parametrize(
    ("shape", "row", "message"),
    [
        ((1, 7), None, "end-to-end detection head"),
        ((2, 2, 6), None, "end-to-end detection head"),
        ((1, 2, 7), None, "end-to-end detection head"),
        ((1, 1, 6), (0, 0, 4, 4, 0.9, 2), "outside the 2 model classes"),
        ((1, 1, 6), (0, 0, 4, 4, 0.9, -1), "outside the 2 model classes"),
        ((1, 1, 6), (0, 0, 4, 4, 0.9, 0.5), "not a whole number"),
        ((1, 1, 6), (0, 0, 4, 4, 0.9, np.nan), "not a whole number"),
    ],
)
def test_decode_end_to_end_refuses_what_it_cannot_read(
    shape: tuple[int, ...], row: tuple[float, ...] | None, message: str
) -> None:
    """Other shapes, and kept rows with an unusable class, are refused; unkept rows are not checked."""
    head = np.zeros(shape, dtype=np.float32)
    if row is not None:
        head[0, 0] = row
    with pytest.raises(OutputLayoutError, match=message):
        decode_end_to_end(head, 2, 0.5)


def test_survivors_runs_nms_only_for_raw_heads() -> None:
    """Two overlapping boxes of one class: a raw head drops one, an end-to-end head only applies the limit."""
    pair = candidates([(0, 0, 10, 10), (0, 0, 10, 9)], [0.9, 0.8], [0, 0])
    assert survivors(pair, "raw", 0.5, 10) == [0]
    assert survivors(pair, "end_to_end", 0.5, 10) == [0, 1]
    assert survivors(pair, "end_to_end", 0.5, 1) == [0]
