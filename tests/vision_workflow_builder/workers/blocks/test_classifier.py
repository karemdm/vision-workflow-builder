"""Tests for vision_workflow_builder.workers.blocks.classifier."""

import numpy as np
import pytest
from PIL import Image

from vision_workflow_builder.workers.blocks.classifier import (
    LETTERBOX_FILL,
    InputSettings,
    class_scores,
    fit_layout,
    input_settings,
    probabilities,
    to_input,
)
from vision_workflow_builder.workers.blocks.yolo import OutputLayoutError


@pytest.mark.parametrize(
    ("metadata", "expected"),
    [
        ({}, InputSettings()),
        (
            {"resize": "stretch", "mean": "[0.485, 0.456, 0.406]", "std": "[0.229, 0.224, 0.225]"},
            InputSettings("stretch", (0.485, 0.456, 0.406), (0.229, 0.224, 0.225)),
        ),
        ({"resize": "squash", "mean": "[]", "std": "[0, 1, 1]"}, InputSettings()),
        ({"mean": "oops(", "std": "[1, 2]"}, InputSettings()),
        ({"mean": '[1, "a", 2]', "std": "[true, 1, 1]"}, InputSettings()),
        ({"mean": "[NaN, 0, 0]", "std": "{}"}, InputSettings()),
        ({"resize": "letterbox", "mean": "[1, 1, 1]"}, InputSettings("letterbox", (1.0, 1.0, 1.0))),
    ],
)
def test_input_settings_come_from_the_metadata_or_the_defaults(
    metadata: dict[str, str], expected: InputSettings
) -> None:
    """Known policies and three finite channel values are used; anything else falls back."""
    assert input_settings(metadata) == expected


@pytest.mark.parametrize(
    ("size", "policy", "expected"),
    [
        ((200, 100), "center_crop", (128, 64, -32, 0)),
        ((200, 100), "letterbox", (64, 32, 0, 16)),
        ((200, 100), "stretch", (64, 64, 0, 0)),
        ((1, 1000), "letterbox", (1, 64, 31, 0)),
    ],
)
def test_fit_layout(size: tuple[int, int], policy: str, expected: tuple[int, int, int, int]) -> None:
    """A centre crop fills the input, a letterbox fits inside it, a stretch ignores the ratio."""
    assert fit_layout(*size, 64, 64, policy) == expected


def test_to_input_normalises_and_lays_out_nchw() -> None:
    """Pixels are scaled to ``[0, 1]``, normalised per channel, bands get the letterbox colour."""
    frame = Image.new("RGB", (20, 10), (255, 0, 51))
    settings = InputSettings("letterbox", (0.0, 0.5, 0.0), (1.0, 0.5, 0.2))
    tensor = to_input(frame, 20, 20, settings)
    assert tensor.shape == (1, 3, 20, 20) and tensor.dtype == np.float32 and tensor.flags.c_contiguous
    assert tensor[0, :, 10, 10] == pytest.approx([1.0, -1.0, 1.0])
    band = np.asarray(LETTERBOX_FILL, dtype=np.float32) / 255.0
    assert tensor[0, :, 0, 0] == pytest.approx((band - [0.0, 0.5, 0.0]) / [1.0, 0.5, 0.2])


@pytest.mark.parametrize("output", [np.array([[1.0, 2.0]]), np.array([1.0, 2.0])])
def test_class_scores_read_one_row(output: np.ndarray) -> None:
    """``[1, classes]`` and ``[classes]`` both give the flat scores."""
    assert class_scores(output, 2).tolist() == [1.0, 2.0]


@pytest.mark.parametrize(
    ("output", "message"),
    [
        (np.zeros((1, 3)), "not a classifier output with 2 classes"),
        (np.zeros((2, 1)), "not a classifier output with 2 classes"),
        (np.zeros((1, 1, 2)), "not a classifier output with 2 classes"),
        (np.array([[np.nan, 1.0]]), "not finite"),
    ],
)
def test_class_scores_refuse_other_layouts(output: np.ndarray, message: str) -> None:
    """A wrong size, batch, rank or a non-finite score is an output layout error."""
    with pytest.raises(OutputLayoutError, match=message):
        class_scores(output, 2)


def test_probabilities_keep_a_distribution_and_softmax_logits() -> None:
    """Scores that already sum to 1 are kept; logits go through a softmax."""
    kept = np.array([0.25, 0.75])
    assert probabilities(kept) is kept
    assert probabilities(np.array([0.0, np.log(3.0)])).tolist() == pytest.approx([0.25, 0.75])
    assert probabilities(np.array([1000.0, 1000.0])).tolist() == pytest.approx([0.5, 0.5])
