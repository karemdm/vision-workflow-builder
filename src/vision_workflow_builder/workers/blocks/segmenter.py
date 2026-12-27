"""Semantic segmenter post-processing in numpy: per-pixel probabilities back on the frame, then RLE masks.

* ``segmenter_settings`` reads the input settings like a classifier (``classifier.input_settings``:
  ``resize``, ``mean``, ``std`` from the ONNX metadata) but stretches the frame by default, as
  segmentation models are trained and exported.
* ``class_maps`` reads the ``[1, classes, height, width]`` output and ``pixel_probabilities`` turns it
  into probabilities over the classes of each cell: kept when every cell already sums to 1, else a softmax.
* ``frame_labels`` takes the grid back onto the frame: the part of the network input that shows the frame
  is scaled (bilinear, class by class) to the frame's pixels, and every pixel takes its most probable
  class; pixels the input did not show (the sides a centre crop cuts) get no class (``NO_CLASS``).
* ``keep_classes`` drops the pixels of unused classes and below the minimum score, ``paste`` puts a frame
  into the image (the more confident frame wins where frames overlap) and ``class_runs`` encodes the
  pixels of each class as a run-length mask with its mean probability.

Adapted from karemdm/activelabel (Apache-2.0): ``unfit_map`` in ``training/workers/fitting.py`` (the shown
part of the input scaled back onto the photo, unshown cells filled) and ``semantic_maps`` /
``semantic_of`` in ``training/workers/own_decode.py`` (softmax over the classes, then the best class and
its confidence per pixel), rewritten with numpy and Pillow instead of torch; the stretch default follows
``LEGACY_RESIZE`` of ``fitting.py``.
"""

from collections.abc import Mapping
from dataclasses import dataclass, replace

import numpy as np
from numpy.typing import NDArray
from PIL import Image

from vision_workflow_builder.workers.blocks.classifier import (
    DISTRIBUTION_TOLERANCE,
    RESIZE_POLICIES,
    STRETCH,
    InputSettings,
    fit_layout,
    input_settings,
)
from vision_workflow_builder.workers.blocks.yolo import OutputLayoutError
from vision_workflow_builder.workflow.blocks.segment_semantic import FoundClass
from vision_workflow_builder.workflow.ports import RleMask

NO_CLASS = -1
"""Label of a pixel without a class."""
MAP_RANK = 3

Maps = NDArray[np.float32]
Labels = NDArray[np.int32]


@dataclass(frozen=True)
class FrameLabels:
    """The class of every pixel of a frame and the probability of that class.

    Attributes:
        labels: ``(height, width)`` model class index per pixel, ``NO_CLASS`` for none.
        scores: ``(height, width)`` probability of the pixel's class (0 where it has none).
    """

    labels: Labels
    scores: Maps


def segmenter_settings(metadata: Mapping[str, str]) -> InputSettings:
    """Read the input settings of a segmenter from its ONNX metadata.

    Args:
        metadata: The model's custom metadata.

    Returns:
        The settings; ``stretch`` unless the metadata names another policy.
    """
    settings = input_settings(metadata)
    resize = metadata.get("resize")
    return replace(settings, resize=resize if resize in RESIZE_POLICIES else STRETCH)


def class_maps(output: NDArray[np.generic], class_count: int) -> Maps:
    """Read the per-pixel scores of a segmenter output.

    Args:
        output: The first model output, ``[1, classes, height, width]`` (or ``[classes, height, width]``).
        class_count: Number of model classes.

    Returns:
        The ``(classes, height, width)`` float32 scores.

    Raises:
        OutputLayoutError: When the output does not hold one map per class or is not finite.
    """
    values = np.asarray(output, dtype=np.float32)
    if values.ndim == MAP_RANK + 1 and values.shape[0] == 1:
        values = values[0]
    if values.ndim != MAP_RANK or values.shape[0] != class_count or min(values.shape) < 1:
        raise OutputLayoutError(
            f"the model output {list(np.shape(output))} is not a segmentation output"
            f" with {class_count} classes"
        )
    if not np.isfinite(values).all():
        raise OutputLayoutError("the model output has scores that are not finite numbers")
    return values


def pixel_probabilities(maps: Maps) -> Maps:
    """Turn per-pixel class scores into probabilities (kept when they already are distributions).

    Args:
        maps: ``(classes, height, width)`` finite scores.

    Returns:
        Probabilities that sum to 1 over the classes of every cell.
    """
    if maps.min() >= 0 and float(np.abs(maps.sum(axis=0) - 1.0).max()) < DISTRIBUTION_TOLERANCE:
        return maps
    shifted = np.exp(maps - maps.max(axis=0, keepdims=True))
    return (shifted / shifted.sum(axis=0, keepdims=True)).astype(np.float32)


def shown_part(
    width: int, height: int, input_width: int, input_height: int, policy: str
) -> tuple[tuple[float, float, float, float], tuple[int, int, int, int]]:
    """Find the part of the network input that shows the frame, and where it lands on the frame.

    Args:
        width: Frame width in pixels.
        height: Frame height in pixels.
        input_width: Network input width.
        input_height: Network input height.
        policy: Resize policy (``classifier.RESIZE_POLICIES``).

    Returns:
        ``(input box, frame box)``: the shown part as ``(x0, y0, x1, y1)`` in input pixels, and the frame
        pixels it covers as half-open ``(x0, y0, x1, y1)``, at least one pixel wide and high.
    """
    new_width, new_height, left, top = fit_layout(width, height, input_width, input_height, policy)
    x0, y0 = max(left, 0), max(top, 0)
    x1, y1 = min(left + new_width, input_width), min(top + new_height, input_height)
    fx0 = min(round((x0 - left) / new_width * width), width - 1)
    fy0 = min(round((y0 - top) / new_height * height), height - 1)
    fx1 = min(max(round((x1 - left) / new_width * width), fx0 + 1), width)
    fy1 = min(max(round((y1 - top) / new_height * height), fy0 + 1), height)
    return (float(x0), float(y0), float(x1), float(y1)), (fx0, fy0, fx1, fy1)


def frame_labels(
    probabilities: Maps, width: int, height: int, input_width: int, input_height: int, policy: str
) -> FrameLabels:
    """Take per-pixel probabilities of the network input back onto the frame.

    Each class map is scaled on its own (bilinear) and compared with the best so far, so memory stays at
    a few frame-sized arrays whatever the number of classes; ties go to the lower class index.

    Args:
        probabilities: ``(classes, grid height, grid width)``; the grid covers the whole input.
        width: Frame width in pixels.
        height: Frame height in pixels.
        input_width: Network input width.
        input_height: Network input height.
        policy: Resize policy the frame was fitted with.

    Returns:
        The class and its probability for every pixel of the frame.
    """
    source, (fx0, fy0, fx1, fy1) = shown_part(width, height, input_width, input_height, policy)
    grid_height, grid_width = probabilities.shape[1:]
    scale_x, scale_y = grid_width / input_width, grid_height / input_height
    box = (source[0] * scale_x, source[1] * scale_y, source[2] * scale_x, source[3] * scale_y)
    size = (fx1 - fx0, fy1 - fy0)
    best = np.full((size[1], size[0]), -1.0, dtype=np.float32)
    label = np.full((size[1], size[0]), NO_CLASS, dtype=np.int32)
    for index, plane in enumerate(probabilities):
        picture = Image.fromarray(np.ascontiguousarray(plane, dtype=np.float32))
        scaled = np.asarray(picture.resize(size, Image.Resampling.BILINEAR, box=box), dtype=np.float32)
        better = scaled > best
        best[better] = scaled[better]
        label[better] = index
    labels = np.full((height, width), NO_CLASS, dtype=np.int32)
    scores = np.zeros((height, width), dtype=np.float32)
    labels[fy0:fy1, fx0:fx1] = label
    scores[fy0:fy1, fx0:fx1] = np.clip(best, 0.0, 1.0)
    return FrameLabels(labels, scores)


def keep_classes(found: FrameLabels, kept: NDArray[np.bool_], min_score: float) -> FrameLabels:
    """Take the class away from pixels of unused classes and pixels below the minimum score.

    Args:
        found: Classes of a frame.
        kept: One flag per model class: ``False`` for classes the node drops.
        min_score: Lowest probability a pixel's class may have.

    Returns:
        The labels with those pixels set to ``NO_CLASS`` and their score to 0.
    """
    labeled = found.labels >= 0
    dropped = labeled & ~kept[np.where(labeled, found.labels, 0)]
    dropped |= labeled & (found.scores < min_score)
    labels = np.where(dropped, NO_CLASS, found.labels).astype(np.int32)
    return FrameLabels(labels, np.where(dropped, 0.0, found.scores).astype(np.float32))


def paste(target: FrameLabels, frame: FrameLabels, left: int, top: int) -> None:
    """Put the classes of a frame into the image where the frame is more confident.

    Args:
        target: Classes of the whole image, changed in place.
        frame: Classes of a frame that lies inside the image.
        left: Column of the frame's top-left pixel in the image.
        top: Row of the frame's top-left pixel in the image.
    """
    height, width = frame.labels.shape
    labels = target.labels[top : top + height, left : left + width]
    scores = target.scores[top : top + height, left : left + width]
    better = (frame.labels >= 0) & ((labels < 0) | (frame.scores > scores))
    labels[better] = frame.labels[better]
    scores[better] = frame.scores[better]


def empty_labels(width: int, height: int) -> FrameLabels:
    """Build the classes of an image where no pixel has a class yet.

    Args:
        width: Image width.
        height: Image height.

    Returns:
        All ``NO_CLASS``, scores 0.
    """
    return FrameLabels(
        np.full((height, width), NO_CLASS, dtype=np.int32), np.zeros((height, width), dtype=np.float32)
    )


def class_runs(found: FrameLabels) -> list[FoundClass]:
    """Encode the pixels of every class present as a run-length mask.

    Args:
        found: Classes of the whole image.

    Returns:
        One entry per class present, in class order, with the mean probability over its pixels.
    """
    height, width = found.labels.shape
    flat, scores = found.labels.ravel(), found.scores.ravel()
    entries: list[FoundClass] = []
    for index in np.unique(flat[flat >= 0]).tolist():
        member = flat == index
        edges = np.flatnonzero(np.diff(member.astype(np.int8), prepend=np.int8(0), append=np.int8(0)))
        counts = np.diff(np.concatenate(([0], edges, [flat.size])))
        mask = RleMask(width=width, height=height, counts=tuple(counts.tolist()))
        entries.append(FoundClass(index=int(index), mask=mask, score=float(scores[member].mean())))
    return entries
