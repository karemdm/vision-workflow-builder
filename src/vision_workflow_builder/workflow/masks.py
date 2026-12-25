"""Mask re-projection: move a run-length mask from the frame of a transform chain to the original image.

Design 02 section 6: a mask is re-projected by warping its RLE with nearest neighbour, a pixel of the
original image being foreground when its centre falls inside a foreground pixel of the mask frame.
Pure Python (no numpy): only the pixels inside the mapped bounding box of the mask's foreground are visited,
so the cost follows the foreground and not the size of the original image.
No code was copied from karemdm/activelabel or karemdm/continuous-learning.
"""

import math

from vision_workflow_builder.workflow.geometry import Box, TransformChain
from vision_workflow_builder.workflow.ports import RleMask


def flatten(mask: RleMask) -> bytearray:
    """Decode a mask into one byte per pixel, row-major.

    Args:
        mask: The mask.

    Returns:
        ``0`` for background and ``1`` for foreground.
    """
    flat = bytearray()
    for index, run in enumerate(mask.counts):
        flat.extend((index % 2).to_bytes(1, "big") * run)
    return flat


def encode_runs(foreground: list[tuple[int, int]], total: int) -> tuple[int, ...]:
    """Build RLE counts from foreground runs.

    Args:
        foreground: Sorted, non-overlapping, non-adjacent ``(start, end)`` half-open runs of the flat mask.
        total: Number of pixels of the mask.

    Returns:
        Alternating background and foreground run lengths starting with background; a single background
        run of ``total`` pixels (nothing for ``total == 0``) when there is no foreground.
    """
    counts: list[int] = []
    position = 0
    for start, end in foreground:
        counts.extend((start - position, end - start))
        position = end
    if not foreground:
        return (total,) if total else ()
    counts.append(total - position)
    return tuple(counts)


def foreground_bounds(mask: RleMask) -> Box | None:
    """Find the bounding box of the foreground from the runs, without decoding the mask.

    Args:
        mask: The mask.

    Returns:
        The box in mask pixels (half-open), or ``None`` when the mask has no foreground.
    """
    width = mask.width
    left, top, right, bottom = width, mask.height, 0, 0
    position = 0
    for index, run in enumerate(mask.counts):
        start, position = position, position + run
        if index % 2 == 0 or run == 0:
            continue
        first, last = start // width, (position - 1) // width
        if first == last:
            left, right = min(left, start % width), max(right, (position - 1) % width + 1)
        else:
            left, right = 0, width
        top, bottom = min(top, first), max(bottom, last + 1)
    return Box(float(left), float(top), float(right), float(bottom)) if bottom > top else None


def reproject_mask(mask: RleMask, chain: TransformChain, width: int, height: int) -> RleMask:
    """Re-project a mask onto the original image.

    Args:
        mask: Mask over the whole frame given by ``chain``.
        chain: Steps from the original image to the mask's frame.
        width: Original image width.
        height: Original image height.

    Returns:
        A mask of ``width`` x ``height`` pixels in the original frame; pixels outside the mask frame
        are background. A mask whose foreground reaches no pixel centre of the original (a tiny mask, or
        foreground only in letterbox padding) gives an empty mask, never an error.
    """
    if chain.is_identity and (mask.width, mask.height) == (width, height):
        return mask
    total = width * height
    bounds = foreground_bounds(mask)
    area = None if bounds is None else chain.box_to_original(bounds, (width, height))
    if area is None:
        return RleMask(width=width, height=height, counts=encode_runs([], total))
    col0, row0, col1, row1 = area.pixel_bounds()
    forward, flat = chain.forward(), flatten(mask)
    runs: list[tuple[int, int]] = []
    for row in range(max(row0, 0), min(row1, height)):
        start: int | None = None
        for column in range(max(col0, 0), min(col1, width)):
            u, v = forward.apply((column + 0.5, row + 0.5))
            iu, iv = math.floor(u), math.floor(v)
            inside = 0 <= iu < mask.width and 0 <= iv < mask.height and flat[iv * mask.width + iu] == 1
            index = row * width + column
            if inside and start is None:
                start = index
            elif not inside and start is not None:
                runs.append((start, index))
                start = None
        if start is not None:
            runs.append((start, row * width + min(col1, width)))
    return RleMask(width=width, height=height, counts=encode_runs(merge_runs(runs), total))


def merge_runs(runs: list[tuple[int, int]]) -> list[tuple[int, int]]:
    """Join runs that touch, such as one that ends a row and one that starts the next.

    Args:
        runs: Sorted half-open runs.

    Returns:
        Runs where touching ones are joined.
    """
    merged: list[tuple[int, int]] = []
    for start, end in runs:
        if merged and merged[-1][1] == start:
            merged[-1] = (merged[-1][0], end)
        else:
            merged.append((start, end))
    return merged
