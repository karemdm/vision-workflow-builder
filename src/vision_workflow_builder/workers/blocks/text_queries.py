"""Open-vocabulary detector (OWL-ViT / OWLv2 style) pre- and post-processing in numpy.

* ``square_layout`` and ``square_input`` pad the frame at the bottom and right to a square in grey (0.5 on
  a 0 to 1 scale, as the ``transformers`` processor of OWLv2 does), resize it to the ``side x side``
  input and normalise it with the CLIP mean and standard deviation, or the ``mean`` / ``std`` of the
  ONNX metadata (``classifier.channel_values``). The layout has no left or top padding, so
  ``yolo.to_frame`` maps boxes back to the frame exactly.
* ``query_columns`` maps the block's prompts to the model's vocabulary indexes (``workflow.prompts``).
* ``decode_queries`` reads ``logits`` ``[1, boxes, vocabulary]`` and ``pred_boxes`` ``[1, boxes, 4]``
  (centre, width and height relative to the padded square): each box scores ``sigmoid(logit)`` for the
  chosen prompts only and keeps its best one, as ``post_process_object_detection`` of OWL-ViT does; the
  label of a candidate is the prompt's position in the block, not the vocabulary index.

Adapted from karemdm/continuous-learning (Apache-2.0): ``pad_square``, ``relative_boxes`` and the CLIP
defaults of ``OwlAdapter`` in ``ml/workers/_owl.py``, and ``preprocess`` in ``ml/workers/_embedding.py``.
"""

from collections.abc import Mapping, Sequence

import numpy as np
from numpy.typing import NDArray
from PIL import Image

from vision_workflow_builder.workers.blocks.classifier import PIXEL_SCALE, channel_values
from vision_workflow_builder.workers.blocks.yolo import (
    BOX_VALUES,
    MAX_CANDIDATES,
    Candidates,
    OutputLayoutError,
    corners_of,
)
from vision_workflow_builder.workflow.geometry import LetterboxLayout, pad_step, resize_step
from vision_workflow_builder.workflow.prompts import prompt_key, vocabulary_index

CLIP_MEAN = (0.48145466, 0.4578275, 0.40821073)
CLIP_STD = (0.26862954, 0.26130258, 0.27577711)
PAD_GREY = 0.5
"""Padding of the square, on a 0 to 1 scale (the ``transformers`` processor's)."""
OUTPUT_RANK = 3

Floats = NDArray[np.float32]


def normalisation(metadata: Mapping[str, str]) -> tuple[tuple[float, ...], tuple[float, ...]]:
    """Read the input normalisation of a zero-shot detector from its ONNX metadata.

    Args:
        metadata: The model's custom metadata.

    Returns:
        ``(mean, std)`` per channel; the CLIP values for what is absent or unusable (a zero std included).
    """
    mean = channel_values(metadata.get("mean"))
    std = channel_values(metadata.get("std"))
    return mean or CLIP_MEAN, std if std is not None and min(std) > 0 else CLIP_STD


def square_layout(width: int, height: int, side: int) -> LetterboxLayout:
    """Lay out a frame in the square input: scaled by ``side / longest side``, put at the top-left corner.

    Args:
        width: Frame width in pixels.
        height: Frame height in pixels.
        side: Side of the network input.

    Returns:
        The layout, with no left or top padding.
    """
    longest = max(width, height)
    scaled_width = max(1, round(width * side / longest))
    scaled_height = max(1, round(height * side / longest))
    steps = (resize_step(width, height, scaled_width, scaled_height), pad_step(0, 0))
    return LetterboxLayout(scaled_width, scaled_height, 0, 0, steps)


def square_input(
    frame: Image.Image, side: int, mean: Sequence[float], std: Sequence[float]
) -> tuple[Floats, LetterboxLayout]:
    """Turn a frame into the input of a zero-shot detector.

    Args:
        frame: RGB frame.
        side: Side of the square network input.
        mean: Per-channel mean of pixels in ``[0, 1]``.
        std: Per-channel standard deviation.

    Returns:
        The ``(1, 3, side, side)`` float32 array and the layout used.
    """
    layout = square_layout(frame.width, frame.height, side)
    scaled = frame.resize((layout.scaled_width, layout.scaled_height), Image.Resampling.BILINEAR)
    canvas = np.full((side, side, 3), PAD_GREY, dtype=np.float32)
    canvas[: layout.scaled_height, : layout.scaled_width] = np.asarray(scaled, dtype=np.float32) / PIXEL_SCALE
    normalised = (canvas - np.asarray(mean, dtype=np.float32)) / np.asarray(std, dtype=np.float32)
    return np.ascontiguousarray(normalised.transpose(2, 0, 1)[None], dtype=np.float32), layout


def query_columns(prompts: Sequence[str], vocabulary: Sequence[str]) -> list[int] | None:
    """Find the vocabulary index of each prompt.

    Args:
        prompts: The block's prompts.
        vocabulary: The model's prompts in index order.

    Returns:
        One index per prompt, in the block's order; ``None`` when a prompt is not in the vocabulary.
    """
    index = vocabulary_index(vocabulary)
    keys = [prompt_key(prompt) for prompt in prompts]
    if any(key not in index for key in keys):
        return None
    return [index[key] for key in keys]


def head_rows(output: NDArray[np.generic], width: int, name: str) -> Floats:
    """Read one ``[1, boxes, width]`` output as ``(boxes, width)`` rows.

    Args:
        output: The output array.
        width: Expected last dimension.
        name: Output name, for the error.

    Returns:
        The float32 rows.

    Raises:
        OutputLayoutError: When the shape does not match or a value is not finite.
    """
    array = np.asarray(output, dtype=np.float32)
    if array.ndim != OUTPUT_RANK or array.shape[0] != 1 or array.shape[2] != width:
        raise OutputLayoutError(f"the model output {name!r} {list(array.shape)} is not [1, boxes, {width}]")
    if not np.isfinite(array).all():
        raise OutputLayoutError(f"the model output {name!r} has values that are not finite numbers")
    rows: Floats = array[0]
    return rows


def decode_queries(
    logits: NDArray[np.generic],
    boxes: NDArray[np.generic],
    columns: Sequence[int],
    vocabulary_size: int,
    side: int,
    threshold: float,
) -> Candidates:
    """Read the candidates of a zero-shot detector for some prompts above a score threshold.

    Args:
        logits: The ``logits`` output, ``[1, boxes, vocabulary]``.
        boxes: The ``pred_boxes`` output, ``[1, boxes, 4]``, relative to the square input.
        columns: Vocabulary index of each prompt of the block.
        vocabulary_size: Number of vocabulary entries of the model.
        side: Side of the square network input.
        threshold: Lowest score kept.

    Returns:
        At most ``MAX_CANDIDATES`` candidates in input pixels, best first; labels are prompt positions.

    Raises:
        OutputLayoutError: When the outputs do not match the vocabulary or each other.
    """
    scores_all = head_rows(logits, vocabulary_size, "logits")
    centred = head_rows(boxes, BOX_VALUES, "pred_boxes")
    if len(scores_all) != len(centred):
        raise OutputLayoutError(f"the model gives {len(scores_all)} rows of logits but {len(centred)} boxes")
    chosen = 1.0 / (1.0 + np.exp(-np.clip(scores_all[:, list(columns)], -80.0, 80.0)))
    labels = chosen.argmax(axis=1)
    scores = chosen.max(axis=1)
    keep = np.flatnonzero(scores >= threshold)
    keep = keep[np.argsort(-scores[keep], kind="stable")][:MAX_CANDIDATES]
    return Candidates(
        boxes=(corners_of(centred[keep]) * np.float32(side)).astype(np.float32),
        scores=scores[keep].astype(np.float32),
        labels=labels[keep].astype(np.int64),
    )
