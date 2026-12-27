"""Tests for vision_workflow_builder.workers.blocks.segmenter."""

import numpy as np
import pytest

from vision_workflow_builder.workers.blocks.classifier import InputSettings
from vision_workflow_builder.workers.blocks.segmenter import (
    NO_CLASS,
    FrameLabels,
    class_maps,
    class_runs,
    empty_labels,
    frame_labels,
    keep_classes,
    paste,
    pixel_probabilities,
    segmenter_settings,
    shown_part,
)
from vision_workflow_builder.workers.blocks.yolo import OutputLayoutError
from vision_workflow_builder.workflow.ports import RleMask

HALVES = np.array([[[0.9, 0.1], [0.9, 0.1]], [[0.1, 0.9], [0.1, 0.9]]], dtype=np.float32)
"""Two classes on a 2 x 2 grid: class 0 on the left column, class 1 on the right one."""


def frame(labels: list[list[int]], scores: list[list[float]]) -> FrameLabels:
    """Build the classes of a small frame.

    Args:
        labels: Class per pixel.
        scores: Probability per pixel.

    Returns:
        The frame labels.
    """
    return FrameLabels(np.array(labels, dtype=np.int32), np.array(scores, dtype=np.float32))


@pytest.mark.parametrize(
    ("metadata", "expected"),
    [
        ({}, InputSettings("stretch")),
        ({"resize": "letterbox"}, InputSettings("letterbox")),
        ({"resize": "squash", "mean": "[0.5, 0.5, 0.5]"}, InputSettings("stretch", (0.5, 0.5, 0.5))),
    ],
)
def test_segmenters_stretch_unless_the_metadata_says_otherwise(
    metadata: dict[str, str], expected: InputSettings
) -> None:
    """The classifier settings are read, but the default resize policy is a stretch."""
    assert segmenter_settings(metadata) == expected


@pytest.mark.parametrize("shape", [(1, 2, 3, 4), (2, 3, 4)])
def test_class_maps_accept_a_batch_of_one_or_none(shape: tuple[int, ...]) -> None:
    """``[1, C, H, W]`` and ``[C, H, W]`` give the ``(C, H, W)`` float32 maps."""
    maps = class_maps(np.zeros(shape, dtype=np.float16), 2)
    assert maps.shape == (2, 3, 4) and maps.dtype == np.float32


@pytest.mark.parametrize(
    ("output", "message"),
    [
        (np.zeros((1, 3, 2, 2)), "not a segmentation output with 2 classes"),
        (np.zeros((2, 2, 2, 2)), "not a segmentation output with 2 classes"),
        (np.zeros((1, 2)), "not a segmentation output with 2 classes"),
        (np.zeros((1, 2, 0, 2)), "not a segmentation output with 2 classes"),
        (np.full((1, 2, 1, 1), np.nan), "not finite"),
    ],
)
def test_class_maps_refuse_other_outputs(output: np.ndarray, message: str) -> None:
    """A wrong class count, batch, rank or an empty or non-finite grid is an output layout error."""
    with pytest.raises(OutputLayoutError, match=message):
        class_maps(output, 2)


def test_pixel_probabilities_keep_distributions_and_softmax_logits() -> None:
    """Cells that already sum to 1 are kept; logits get a softmax over the classes of each cell."""
    assert pixel_probabilities(HALVES) is HALVES
    logits = np.array([[[0.0]], [[np.log(3.0)]]], dtype=np.float32)
    assert pixel_probabilities(logits)[:, 0, 0] == pytest.approx([0.25, 0.75])


@pytest.mark.parametrize(
    ("policy", "expected"),
    [
        ("stretch", ((0.0, 0.0, 64.0, 64.0), (0, 0, 200, 100))),
        ("letterbox", ((0.0, 16.0, 64.0, 48.0), (0, 0, 200, 100))),
        ("center_crop", ((0.0, 0.0, 64.0, 64.0), (50, 0, 150, 100))),
    ],
)
def test_shown_part_finds_where_the_input_shows_the_frame(
    policy: str, expected: tuple[tuple[float, ...], tuple[int, ...]]
) -> None:
    """Letterbox bands are outside the input box; a centre crop shows only the middle of the frame."""
    assert shown_part(200, 100, 64, 64, policy) == expected


def test_frame_labels_scale_the_grid_back_onto_the_frame() -> None:
    """Each pixel takes its most probable class after a bilinear scaling of the grid."""
    found = frame_labels(HALVES, 4, 2, 8, 8, "stretch")
    assert found.labels.tolist() == [[0, 0, 1, 1], [0, 0, 1, 1]]
    assert found.scores[0, 0] == pytest.approx(0.9) and found.scores[0, 1] == pytest.approx(0.7)


def test_frame_labels_leave_pixels_a_centre_crop_cut_without_a_class() -> None:
    """The sides of the frame the input never saw get ``NO_CLASS`` and score 0."""
    found = frame_labels(HALVES, 8, 4, 4, 4, "center_crop")
    assert found.labels[0].tolist() == [NO_CLASS, NO_CLASS, 0, 0, 1, 1, NO_CLASS, NO_CLASS]
    assert found.scores[0, 0] == 0.0


def test_keep_classes_drops_unused_classes_and_low_scores() -> None:
    """Pixels of a dropped class, or below the minimum score, lose their class."""
    found = frame([[0, 1, 2, NO_CLASS]], [[0.9, 0.4, 0.8, 0.0]])
    kept = keep_classes(found, np.array([True, True, False]), 0.5)
    assert kept.labels.tolist() == [[0, NO_CLASS, NO_CLASS, NO_CLASS]]
    assert kept.scores[0].tolist() == pytest.approx([0.9, 0.0, 0.0, 0.0])


def test_paste_keeps_the_more_confident_frame_where_frames_overlap() -> None:
    """A frame writes its classed pixels where the image has none or a lower score."""
    image = empty_labels(3, 1)
    paste(image, frame([[0, 0]], [[0.6, 0.6]]), 0, 0)
    paste(image, frame([[1, 1]], [[0.5, 0.9]]), 1, 0)
    paste(image, frame([[NO_CLASS]], [[0.0]]), 2, 0)
    assert image.labels.tolist() == [[0, 0, 1]]
    assert image.scores[0].tolist() == pytest.approx([0.6, 0.6, 0.9])


def test_class_runs_encode_each_class_present() -> None:
    """One run-length mask per class present, with the mean probability of its pixels."""
    found = frame([[1, 0, 0], [NO_CLASS, 0, 0]], [[0.2, 0.5, 0.7], [0.0, 0.9, 0.9]])
    runs = class_runs(found)
    assert [entry.index for entry in runs] == [0, 1]
    assert runs[0].mask == RleMask.from_rows([[False, True, True], [False, True, True]])
    assert runs[0].score == pytest.approx(0.75)
    assert runs[1].mask == RleMask.from_rows([[True, False, False], [False, False, False]])
    assert class_runs(empty_labels(2, 2)) == []
