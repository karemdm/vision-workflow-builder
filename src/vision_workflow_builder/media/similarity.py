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


def band_layout(width: int, bands: int) -> list[tuple[int, int]]:
    """Split ``width`` bits into ``bands`` contiguous bands of nearly equal size.

    Args:
        width: Number of bits to cover.
        bands: Number of bands, between 1 and ``width``.

    Returns:
        A ``(shift, mask)`` pair for each band; together the masks cover every bit exactly once.
    """
    layout: list[tuple[int, int]] = []
    shift = 0
    for band in range(bands):
        size = width // bands + (1 if band < width % bands else 0)
        layout.append((shift, (1 << size) - 1))
        shift += size
    return layout


def union_roots(parents: list[int], first: int, second: int) -> None:
    """Merge the sets of two items, keeping the lowest index as the root.

    Args:
        parents: Parent index of each item.
        first: First item.
        second: Second item.
    """
    low, high = sorted((find_root(parents, first), find_root(parents, second)))
    parents[high] = low


def union_all_pairs(parents: list[int], hashes: Sequence[int], items: list[int], max_distance: int) -> None:
    """Merge the items whose hashes are within ``max_distance`` by comparing every pair.

    Args:
        parents: Union-find forest to update.
        hashes: Hash of each item.
        items: Item indexes to compare.
        max_distance: Largest Hamming distance still considered a near-duplicate.
    """
    for position, first in enumerate(items):
        for second in items[position + 1 :]:
            if hamming_distance(hashes[first], hashes[second]) <= max_distance:
                union_roots(parents, first, second)


def union_candidates(
    parents: list[int], hashes: Sequence[int], representatives: list[int], max_distance: int
) -> None:
    """Merge the representatives whose hashes are within ``max_distance``, without an all-pairs scan.

    This is multi-index hashing. Two hashes that differ in at most ``max_distance`` bits must agree
    exactly on at least one of ``max_distance + 1`` bands (pigeonhole), so only hashes that share a
    band value are compared, and every comparison is verified with the real distance.

    Args:
        parents: Union-find forest to update.
        hashes: Hash of each item.
        representatives: One item index per distinct hash.
        max_distance: Largest Hamming distance still considered a near-duplicate.
    """
    width = max(1, max(hashes[item] for item in representatives).bit_length())
    if max_distance >= width:
        for item in representatives:
            union_roots(parents, representatives[0], item)
        return
    for shift, mask in band_layout(width, max_distance + 1):
        buckets: dict[int, list[int]] = {}
        for item in representatives:
            buckets.setdefault((hashes[item] >> shift) & mask, []).append(item)
        for bucket in buckets.values():
            union_all_pairs(parents, hashes, bucket, max_distance)


def group_near_duplicates(hashes: Sequence[int], max_distance: int) -> list[list[int]]:
    """Group hashes whose distance is at most ``max_distance``, transitively.

    Identical hashes are merged first and the rest are compared by multi-index hashing, so the cost
    stays far below the ``n * (n - 1) / 2`` comparisons of a full scan for realistic thresholds. The
    result is exactly what comparing every pair would give. Negative hashes are not 64-bit
    perceptual hashes and fall back to the full scan.

    Args:
        hashes: Hash of each item.
        max_distance: Largest Hamming distance still considered a near-duplicate; ``0`` groups only
            identical hashes.

    Returns:
        Groups of item indexes. Each group is sorted ascending and groups are ordered by their first
        index; items with no near-duplicate form a group of one.
    """
    parents = list(range(len(hashes)))
    if max_distance >= 0:
        first_with_hash: dict[int, int] = {}
        for item, value in enumerate(hashes):
            if value in first_with_hash:
                parents[item] = first_with_hash[value]
            else:
                first_with_hash[value] = item
        representatives = list(first_with_hash.values())
        if min(hashes, default=0) < 0:
            union_all_pairs(parents, hashes, representatives, max_distance)
        elif len(representatives) > 1:
            union_candidates(parents, hashes, representatives, max_distance)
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
