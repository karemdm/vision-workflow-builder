"""YOLO-style detection pre- and post-processing in numpy: letterbox, decode, NMS, back to the frame.

* ``letterbox`` resizes keeping the aspect ratio and pads with grey 114, using the engine's own
  ``letterbox_layout`` (``workflow/geometry.py``) so the inverse mapping is the exact inverse of the
  steps; pixels are RGB scaled to ``[0, 1]`` in an ``NCHW`` float32 array.
* ``decode`` reads the raw head ``[1, 4 + classes, anchors]`` (or its transpose): centre, width and
  height in input pixels, then one score per class; each anchor keeps its best class.
* ``decode_end_to_end`` reads an end-to-end head ``[1, N, 6]`` (rows ``x1, y1, x2, y2, score, class``,
  NMS already applied in the graph); ``survivors`` then replaces ``suppress`` and only applies the limit.
* ``suppress`` is greedy NMS per class, best score first, ties broken by candidate index.
* ``to_frame`` maps boxes from the network input back to the frame and clips them to it.

Adapted from karemdm/activelabel (Apache-2.0): ``yolo_rows`` and ``corners_of`` in
``training/workers/own_decode.py`` and ``yolo_letterbox`` in ``training/workers/fitting.py``; NMS
adapted from ``suppress`` in karemdm/continuous-learning (Apache-2.0), ``ml/workers/_matching.py``,
vectorised per kept box.
"""

from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np
from numpy.typing import NDArray
from PIL import Image

from vision_workflow_builder.workflow.geometry import Box, LetterboxLayout, TransformChain, letterbox_layout

FILL = 114
BOX_VALUES = 4
END_TO_END_VALUES = 6
HEAD_RAW = "raw"
HEAD_END_TO_END = "end_to_end"
"""Head kinds of ``core/model_heads.py``; workers may not import ``core``, a test keeps them equal."""
PIXEL_SCALE = 255.0
MAX_CANDIDATES = 30_000
"""Most candidates kept before NMS (best scores first), as Ultralytics does, so NMS stays fast."""

Floats = NDArray[np.float32]


class OutputLayoutError(ValueError):
    """The network output is not a YOLO detection head for the expected number of classes."""


@dataclass(frozen=True)
class Candidates:
    """Boxes found by the network, in input pixels.

    Attributes:
        boxes: ``(n, 4)`` corners ``x0, y0, x1, y1``.
        scores: ``(n,)`` best class score of each box.
        labels: ``(n,)`` model class index of each box.
    """

    boxes: Floats
    scores: Floats
    labels: NDArray[np.int64]


def letterbox(image: Image.Image, width: int, height: int) -> tuple[Floats, LetterboxLayout]:
    """Fit an image into the network input.

    Args:
        image: RGB image.
        width: Network input width.
        height: Network input height.

    Returns:
        The ``(1, 3, height, width)`` float32 array and the layout used.
    """
    layout = letterbox_layout(image.width, image.height, width, height)
    canvas = Image.new("RGB", (width, height), (FILL, FILL, FILL))
    resized = image.resize((layout.scaled_width, layout.scaled_height), Image.Resampling.BILINEAR)
    canvas.paste(resized, (layout.left, layout.top))
    array = np.asarray(canvas, dtype=np.float32).transpose(2, 0, 1)[None] / PIXEL_SCALE
    return np.ascontiguousarray(array), layout


def corners_of(centred: Floats) -> Floats:
    """Convert boxes given as centre, width and height into corners.

    Args:
        centred: ``(n, 4)`` as ``cx, cy, w, h``.

    Returns:
        ``(n, 4)`` as ``x0, y0, x1, y1``.
    """
    cx, cy, w, h = centred[:, 0], centred[:, 1], centred[:, 2], centred[:, 3]
    return np.stack([cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], axis=1)


def anchor_rows(output: NDArray[np.generic], class_count: int) -> Floats:
    """Put the raw head in one row per anchor.

    Args:
        output: ``(1, 4 + classes, anchors)`` or ``(1, anchors, 4 + classes)``.
        class_count: Number of model classes.

    Returns:
        ``(anchors, 4 + classes)`` float32 rows.

    Raises:
        OutputLayoutError: When neither layout matches.
    """
    array = np.asarray(output, dtype=np.float32)
    width = BOX_VALUES + class_count
    if array.ndim == 3 and array.shape[0] == 1:
        if array.shape[1] == width:
            return np.ascontiguousarray(array[0].T)
        if array.shape[2] == width:
            rows: Floats = array[0]
            return rows
    raise OutputLayoutError(
        f"the model output {list(array.shape)} is not a YOLO detection head with {class_count} classes"
    )


def decode(output: NDArray[np.generic], class_count: int, threshold: float) -> Candidates:
    """Read the candidates of a raw YOLO head above a score threshold.

    Args:
        output: The first network output.
        class_count: Number of model classes.
        threshold: Lowest score kept.

    Returns:
        At most ``MAX_CANDIDATES`` candidates, best first.
    """
    rows = anchor_rows(output, class_count)
    scores_all = rows[:, BOX_VALUES:]
    labels = scores_all.argmax(axis=1) if class_count else np.zeros(len(rows), dtype=np.int64)
    scores = scores_all.max(axis=1) if class_count else np.zeros(len(rows), dtype=np.float32)
    keep = np.flatnonzero(scores >= threshold)
    keep = keep[np.argsort(-scores[keep], kind="stable")][:MAX_CANDIDATES]
    return Candidates(
        boxes=corners_of(rows[keep, :BOX_VALUES]),
        scores=scores[keep].astype(np.float32),
        labels=labels[keep].astype(np.int64),
    )


def decode_end_to_end(output: NDArray[np.generic], class_count: int, threshold: float) -> Candidates:
    """Read the candidates of an end-to-end head above a score threshold, without NMS.

    Args:
        output: The first network output, ``(1, N, 6)`` rows ``x1, y1, x2, y2, score, class``
            in input pixels.
        class_count: Number of model classes.
        threshold: Lowest score kept.

    Returns:
        At most ``MAX_CANDIDATES`` candidates, best first (equal scores: row order).

    Raises:
        OutputLayoutError: When the output is not ``(1, N, 6)`` or a kept row names a class that is not
            an integer index of the model.
    """
    array = np.asarray(output, dtype=np.float32)
    if array.ndim != 3 or array.shape[0] != 1 or array.shape[2] != END_TO_END_VALUES:
        raise OutputLayoutError(
            f"the model output {list(array.shape)} is not an end-to-end detection head [1, N, 6]"
        )
    rows: Floats = array[0]
    scores = rows[:, BOX_VALUES]
    keep = np.flatnonzero(scores >= threshold)
    keep = keep[np.argsort(-scores[keep], kind="stable")][:MAX_CANDIDATES]
    classes = rows[keep, BOX_VALUES + 1]
    if not (np.all(np.isfinite(classes)) and np.all(classes == np.floor(classes))):
        raise OutputLayoutError("the end-to-end head has a row whose class is not a whole number")
    if np.any((classes < 0) | (classes >= class_count)):
        raise OutputLayoutError(f"the end-to-end head names a class outside the {class_count} model classes")
    return Candidates(
        boxes=np.ascontiguousarray(rows[keep, :BOX_VALUES]),
        scores=scores[keep].astype(np.float32),
        labels=classes.astype(np.int64),
    )


def keep_labels(candidates: Candidates, allowed: Sequence[int]) -> Candidates:
    """Keep only the candidates of some model classes.

    Args:
        candidates: Boxes, scores and labels.
        allowed: Model class indexes to keep.

    Returns:
        The candidates of those classes, in the same order.
    """
    mask = np.isin(candidates.labels, np.asarray(allowed, dtype=np.int64))
    return Candidates(
        boxes=candidates.boxes[mask], scores=candidates.scores[mask], labels=candidates.labels[mask]
    )


def iou_with(box: Floats, others: Floats) -> Floats:
    """Intersection over union of one box with several.

    Args:
        box: ``(4,)`` corners.
        others: ``(n, 4)`` corners.

    Returns:
        ``(n,)`` IoU values (0 when the union is empty).
    """
    width = np.clip(np.minimum(box[2], others[:, 2]) - np.maximum(box[0], others[:, 0]), 0.0, None)
    height = np.clip(np.minimum(box[3], others[:, 3]) - np.maximum(box[1], others[:, 1]), 0.0, None)
    inter = width * height
    area = max(float(box[2] - box[0]), 0.0) * max(float(box[3] - box[1]), 0.0)
    areas = np.clip(others[:, 2] - others[:, 0], 0.0, None) * np.clip(others[:, 3] - others[:, 1], 0.0, None)
    union = area + areas - inter
    result: Floats = np.where(union > 0, inter / np.maximum(union, 1e-12), 0.0).astype(np.float32)
    return result


def suppress(candidates: Candidates, max_iou: float, limit: int) -> list[int]:
    """Greedy non-maximum suppression per class.

    Args:
        candidates: Boxes, scores and labels.
        max_iou: A box overlapping a better box of its class by more than this is dropped.
        limit: Most boxes kept.

    Returns:
        Indexes of the kept candidates, best first (equal scores: lower index first).
    """
    order = np.lexsort((np.arange(len(candidates.scores)), -candidates.scores))
    alive = np.ones(len(order), dtype=bool)
    kept: list[int] = []
    for position, index in enumerate(order):
        if not alive[position]:
            continue
        kept.append(int(index))
        if len(kept) >= limit:
            break
        rest = order[position + 1 :]
        same = candidates.labels[rest] == candidates.labels[index]
        overlap = iou_with(candidates.boxes[index], candidates.boxes[rest]) > max_iou
        alive[position + 1 :] &= ~(same & overlap)
    return kept


def survivors(candidates: Candidates, head: str, max_iou: float, limit: int) -> list[int]:
    """Pick the candidates to keep: NMS for a raw head, only the limit for an end-to-end one.

    Args:
        candidates: Boxes, scores and labels, best first.
        head: ``raw`` or ``end_to_end``.
        max_iou: NMS overlap limit (raw heads only).
        limit: Most boxes kept.

    Returns:
        Indexes of the kept candidates, best first.
    """
    if head == HEAD_END_TO_END:
        return list(range(min(len(candidates.scores), limit)))
    return suppress(candidates, max_iou, limit)


def to_frame(box: Floats, layout: LetterboxLayout, frame_width: int, frame_height: int) -> Box | None:
    """Map a box from the network input back to the frame.

    Args:
        box: ``(4,)`` corners in input pixels.
        layout: Letterbox layout used for the input.
        frame_width: Frame width (clip limit).
        frame_height: Frame height (clip limit).

    Returns:
        The box in frame pixels, clipped to the frame; ``None`` when it is not finite, is empty or
        has no area left.
    """
    x0, y0, x1, y1 = (float(value) for value in box)
    if not (np.all(np.isfinite(box)) and x1 > x0 and y1 > y0):
        return None
    return TransformChain(layout.steps).box_to_original(Box(x0, y0, x1, y1), (frame_width, frame_height))
