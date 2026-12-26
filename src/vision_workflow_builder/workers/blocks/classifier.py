"""Classifier pre- and post-processing in numpy: fit the frame to the input, normalise, read the scores.

* ``input_settings`` reads how the network wants its input from the ONNX metadata: ``resize``
  (``center_crop``, ``stretch`` or ``letterbox``) and ``mean`` / ``std`` (JSON lists of three values of
  pixels in ``[0, 1]``), as ActiveLabel exports record them. Without them the input is a centre crop of
  pixels in ``[0, 1]`` (mean 0, std 1), as Ultralytics classifiers are trained and exported.
* ``to_input`` fits the frame into the ``width x height`` input by that policy and returns the ``NCHW``
  float32 array, ``(pixels / 255 - mean) / std``.
* ``class_scores`` reads the ``[1, classes]`` output and ``probabilities`` turns it into probabilities:
  kept when it already is a distribution, else a softmax.

Adapted from karemdm/activelabel (Apache-2.0): ``fit_layout`` and ``fit_image`` in
``training/workers/fitting.py`` (generalised to a non-square input), ``to_array`` and ``softmax_scores``
in ``training/workers/own_decode.py`` and ``metadata_input`` in ``training/workers/own_engines.py``.
"""

import json
from collections.abc import Mapping
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray
from PIL import Image

from vision_workflow_builder.workers.blocks.yolo import OutputLayoutError

CENTER_CROP = "center_crop"
STRETCH = "stretch"
LETTERBOX = "letterbox"
RESIZE_POLICIES = (CENTER_CROP, STRETCH, LETTERBOX)
LETTERBOX_FILL = (124, 116, 104)
"""Colour of letterbox bands: the ImageNet mean, about zero after normalisation (as in ActiveLabel)."""
PIXEL_SCALE = 255.0
CHANNELS = 3
DISTRIBUTION_TOLERANCE = 1e-3
"""Largest distance of the sum of the scores from 1 that still reads as probabilities."""

Floats = NDArray[np.float64]


@dataclass(frozen=True)
class InputSettings:
    """How a classifier wants its input.

    Attributes:
        resize: One of ``RESIZE_POLICIES``.
        mean: Per-channel mean of pixels in ``[0, 1]``.
        std: Per-channel standard deviation.
    """

    resize: str = CENTER_CROP
    mean: tuple[float, float, float] = (0.0, 0.0, 0.0)
    std: tuple[float, float, float] = (1.0, 1.0, 1.0)


def channel_values(text: str | None) -> tuple[float, float, float] | None:
    """Read a JSON list of three positive-or-zero channel values.

    Args:
        text: The metadata value, if any.

    Returns:
        The three values, or ``None`` when absent or not three finite numbers.
    """
    try:
        values = json.loads(text or "[]")
    except ValueError:
        return None
    if not isinstance(values, list) or len(values) != CHANNELS:
        return None
    if not all(isinstance(value, int | float) and not isinstance(value, bool) for value in values):
        return None
    first, second, third = (float(value) for value in values)
    return (first, second, third) if np.isfinite([first, second, third]).all() else None


def input_settings(metadata: Mapping[str, str]) -> InputSettings:
    """Read the input settings of a classifier from its ONNX metadata.

    Args:
        metadata: The model's custom metadata.

    Returns:
        The settings; defaults for what is absent or unusable (a zero ``std`` included).
    """
    resize = metadata.get("resize")
    mean = channel_values(metadata.get("mean"))
    std = channel_values(metadata.get("std"))
    return InputSettings(
        resize=resize if resize in RESIZE_POLICIES else CENTER_CROP,
        mean=mean or InputSettings.mean,
        std=std if std is not None and min(std) > 0 else InputSettings.std,
    )


def fit_layout(
    width: int, height: int, input_width: int, input_height: int, policy: str
) -> tuple[int, int, int, int]:
    """Place a frame in the network input.

    Args:
        width: Frame width in pixels.
        height: Frame height in pixels.
        input_width: Network input width.
        input_height: Network input height.
        policy: One of ``RESIZE_POLICIES``.

    Returns:
        ``(scaled width, scaled height, left, top)``: the frame is scaled to that size and its top-left
        corner put at ``(left, top)`` (negative with ``center_crop``: that part is cut).
    """
    if policy == STRETCH:
        return input_width, input_height, 0, 0
    ratios = (input_width / width, input_height / height)
    scale = max(ratios) if policy == CENTER_CROP else min(ratios)
    new_width, new_height = max(1, round(width * scale)), max(1, round(height * scale))
    return new_width, new_height, (input_width - new_width) // 2, (input_height - new_height) // 2


def to_input(
    frame: Image.Image, input_width: int, input_height: int, settings: InputSettings
) -> NDArray[np.float32]:
    """Turn a frame into the classifier input.

    Args:
        frame: RGB frame.
        input_width: Network input width.
        input_height: Network input height.
        settings: Resize policy and normalisation.

    Returns:
        The ``(1, 3, height, width)`` float32 array.
    """
    new_width, new_height, left, top = fit_layout(
        frame.width, frame.height, input_width, input_height, settings.resize
    )
    scaled = frame.resize((new_width, new_height), Image.Resampling.BILINEAR)
    canvas = Image.new("RGB", (input_width, input_height), LETTERBOX_FILL)
    canvas.paste(scaled, (left, top))
    pixels = np.asarray(canvas, dtype=np.float32) / PIXEL_SCALE
    normalised = (pixels - np.asarray(settings.mean, dtype=np.float32)) / np.asarray(
        settings.std, dtype=np.float32
    )
    return np.ascontiguousarray(normalised.transpose(2, 0, 1)[None], dtype=np.float32)


def class_scores(output: NDArray[np.generic], class_count: int) -> Floats:
    """Read the scores of a classifier output.

    Args:
        output: The first model output, ``[1, classes]`` (or ``[classes]``).
        class_count: Number of model classes.

    Returns:
        One finite score per class, in model index order.

    Raises:
        OutputLayoutError: When the output does not hold exactly one score per class or is not finite.
    """
    values = np.asarray(output, dtype=np.float64)
    if values.ndim > 2 or values.size != class_count or (values.ndim == 2 and values.shape[0] != 1):
        raise OutputLayoutError(
            f"the model output {list(values.shape)} is not a classifier output with {class_count} classes"
        )
    flat = values.reshape(-1)
    if not np.isfinite(flat).all():
        raise OutputLayoutError("the model output has scores that are not finite numbers")
    return flat


def probabilities(scores: Floats) -> Floats:
    """Turn class scores into probabilities (kept when they already are a distribution).

    Args:
        scores: One finite score per class.

    Returns:
        Probabilities that sum to 1.
    """
    if scores.min() >= 0 and abs(scores.sum() - 1.0) < DISTRIBUTION_TOLERANCE:
        return scores
    shifted: Floats = np.exp(scores - scores.max())
    total = float(shifted.sum())
    return shifted / total
