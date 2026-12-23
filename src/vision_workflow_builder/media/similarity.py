"""Perceptual hashing and grouping of near-duplicate images and video frames."""

from collections.abc import Sequence
from typing import cast

from PIL import Image

HASH_WIDTH = 8
HASH_HEIGHT = 8
HIGH_DEPTH_MODES = frozenset({"I", "I;16", "I;16B", "I;16L", "I;16N", "F"})


def dhash(image: Image.Image) -> int:
    """Compute a 64-bit difference hash.

    The image is reduced to a 9x8 grayscale thumbnail (16-bit and float images keep their full range
    instead of being clipped to 8 bits); each bit tells whether a pixel is brighter than
    its right neighbour. Row-major, first comparison is the most significant bit.

    Args:
        image: Any Pillow image.

    Returns:
        A 64-bit integer hash.
    """
    gray = image.convert("F") if image.mode in HIGH_DEPTH_MODES else image.convert("L")
    small = gray.resize((HASH_WIDTH + 1, HASH_HEIGHT), Image.Resampling.LANCZOS)
    pixels = cast("list[float]", list(small.get_flattened_data()))
    value = 0
    for row in range(HASH_HEIGHT):
        offset = row * (HASH_WIDTH + 1)
        for column in range(HASH_WIDTH):
            value = (value << 1) | int(pixels[offset + column] > pixels[offset + column + 1])
    return value


def hamming_distance(first: int, second: int) -> int:
    """Count the differing bits of two hashes.

    Args:
        first: First hash.
        second: Second hash.

    Returns:
        The Hamming distance.
    """
    return (first ^ second).bit_count()


def find_root(parents: list[int], item: int) -> int:
    """Find the representative of an item in a union-find forest, compressing the path.

    Args:
        parents: Parent index of each item.
        item: Item to look up.

    Returns:
        The root index.
    """
    while parents[item] != item:
        parents[item] = parents[parents[item]]
        item = parents[item]
    return item


def group_near_duplicates(hashes: Sequence[int], max_distance: int) -> list[list[int]]:
    """Group hashes whose distance is at most ``max_distance``, transitively.

    Args:
        hashes: Hash of each item.
        max_distance: Largest Hamming distance still considered a near-duplicate; ``0`` groups only
            identical hashes.

    Returns:
        Groups of item indexes. Each group is sorted ascending and groups are ordered by their first
        index; items with no near-duplicate form a group of one.
    """
    parents = list(range(len(hashes)))
    for first in range(len(hashes)):
        for second in range(first + 1, len(hashes)):
            if hamming_distance(hashes[first], hashes[second]) <= max_distance:
                low, high = sorted((find_root(parents, first), find_root(parents, second)))
                parents[high] = low
    groups: dict[int, list[int]] = {}
    for item in range(len(hashes)):
        groups.setdefault(find_root(parents, item), []).append(item)
    return [groups[root] for root in sorted(groups)]


def segment_video_frames(hashes: Sequence[int], max_distance: int) -> list[range]:
    """Cut a frame sequence into runs of consecutive similar frames.

    A frame joins the current run when it is within ``max_distance`` of the previous frame, so a slow
    drift stays in one run and similar frames are never split.

    Args:
        hashes: Hash of each frame, in video order.
        max_distance: Largest Hamming distance between neighbours inside a run.

    Returns:
        Contiguous ranges that cover every frame index exactly once, in order.
    """
    segments: list[range] = []
    start = 0
    for index in range(1, len(hashes)):
        if hamming_distance(hashes[index - 1], hashes[index]) > max_distance:
            segments.append(range(start, index))
            start = index
    if hashes:
        segments.append(range(start, len(hashes)))
    return segments
