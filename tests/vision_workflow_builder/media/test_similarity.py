"""Tests for vision_workflow_builder.media.similarity."""

import random
import time
from collections.abc import Sequence

import pytest
from PIL import Image, ImageDraw

from vision_workflow_builder.media.similarity import (
    dhash,
    group_near_duplicates,
    hamming_distance,
    segment_video_frames,
)


def brute_force_groups(hashes: Sequence[int], max_distance: int) -> list[list[int]]:
    """Group hashes by comparing every pair, as the reference the fast grouping must match.

    Args:
        hashes: Hash of each item.
        max_distance: Largest Hamming distance still considered a near-duplicate.

    Returns:
        Groups sorted ascending and ordered by first index.
    """
    labels = list(range(len(hashes)))
    for first in range(len(hashes)):
        for second in range(first + 1, len(hashes)):
            if (hashes[first] ^ hashes[second]).bit_count() <= max_distance:
                merged = labels[second]
                if merged != labels[first]:
                    labels = [labels[first] if label == merged else label for label in labels]
    groups: dict[int, list[int]] = {}
    for item, label in enumerate(labels):
        groups.setdefault(label, []).append(item)
    return sorted(groups.values())


def clustered_hashes(count: int, seed: int, bits: int = 64) -> list[int]:
    """Build random hashes where many items are a few bit flips away from an earlier one.

    Args:
        count: Number of hashes.
        seed: Random seed.
        bits: Hash width in bits.

    Returns:
        Hashes with exact duplicates, close neighbours and isolated values.
    """
    rng = random.Random(seed)
    hashes: list[int] = []
    for _ in range(count):
        if hashes and rng.random() < 0.7:
            value = rng.choice(hashes)
            for bit in rng.sample(range(bits), rng.randint(0, min(6, bits))):
                value ^= 1 << bit
        else:
            value = rng.getrandbits(bits)
        hashes.append(value)
    return hashes


def striped(offset: int) -> Image.Image:
    """Build an image with vertical stripes shifted by an offset.

    Args:
        offset: Horizontal shift in pixels.

    Returns:
        An RGB image.
    """
    image = Image.new("RGB", (90, 80), "black")
    draw = ImageDraw.Draw(image)
    for left in range(-20 + offset, 90, 20):
        draw.rectangle((left, 0, left + 9, 80), fill="white")
    return image


def test_dhash_fits_64_bits_and_is_stable() -> None:
    """The hash is a 64-bit integer, identical for identical images."""
    value = dhash(striped(0))
    assert 0 <= value < 2**64
    assert dhash(striped(0)) == value


def test_dhash_known_gradient() -> None:
    """A left-to-right gradient that darkens sets every bit."""
    gradient = Image.linear_gradient("L").rotate(-90).resize((90, 80))
    assert dhash(gradient) in {0, 2**64 - 1}
    assert dhash(gradient.transpose(Image.Transpose.FLIP_LEFT_RIGHT)) == 2**64 - 1 - dhash(gradient)


def test_dhash_ignores_mode_and_small_rescale() -> None:
    """Colour mode and a mild resize barely change the hash."""
    base = striped(0)
    assert hamming_distance(dhash(base), dhash(base.convert("L"))) == 0
    assert hamming_distance(dhash(base), dhash(base.resize((180, 160)))) <= 4


def test_dhash_differs_for_different_images() -> None:
    """Very different images are far apart."""
    assert hamming_distance(dhash(striped(0)), dhash(striped(10))) > 10


def test_hamming_distance() -> None:
    """The distance counts differing bits."""
    assert hamming_distance(0b1010, 0b0110) == 2
    assert hamming_distance(5, 5) == 0
    assert hamming_distance(0, 2**64 - 1) == 64


def test_grouping_distance_zero() -> None:
    """With distance 0 only identical hashes are grouped."""
    assert group_near_duplicates([7, 9, 7, 9, 1], 0) == [[0, 2], [1, 3], [4]]


def test_grouping_is_transitive() -> None:
    """A chain of close hashes ends in one group even if its ends are far apart."""
    assert group_near_duplicates([0b0000, 0b0011, 0b1111], 2) == [[0, 1, 2]]


def test_grouping_ties_resolve_deterministically() -> None:
    """Equidistant items always join the same, lowest-indexed group."""
    hashes = [0b0001, 0b0000, 0b0010, 0b1111_0000_0000]
    first = group_near_duplicates(hashes, 1)
    assert first == [[0, 1, 2], [3]]
    assert group_near_duplicates(list(hashes), 1) == first


def test_grouping_order_is_by_first_index() -> None:
    """Groups are ordered by first member, members ascending."""
    assert group_near_duplicates([5, 1, 5, 1], 0) == [[0, 2], [1, 3]]


def test_grouping_empty_and_single() -> None:
    """Edge cases return the obvious result."""
    assert group_near_duplicates([], 3) == []
    assert group_near_duplicates([42], 3) == [[0]]


@pytest.mark.parametrize("max_distance", [0, 1, 2, 3, 5, 8, 16, 63, 64, 100])
@pytest.mark.parametrize("bits", [1, 5, 64])
def test_grouping_matches_the_all_pairs_reference(max_distance: int, bits: int) -> None:
    """Random hashes, ties and threshold edges give exactly the all-pairs result."""
    hashes = clustered_hashes(120, seed=max_distance * 100 + bits, bits=bits)
    assert group_near_duplicates(hashes, max_distance) == brute_force_groups(hashes, max_distance)


def test_grouping_threshold_edge_is_inclusive() -> None:
    """Hashes exactly ``max_distance`` apart are grouped and one bit further are not."""
    assert group_near_duplicates([0, 0b111], 3) == [[0, 1]]
    assert group_near_duplicates([0, 0b1111], 3) == [[0], [1]]


@pytest.mark.parametrize("max_distance", [-1, 0, 2])
def test_grouping_handles_negative_input_like_the_reference(max_distance: int) -> None:
    """Negative thresholds group nothing and negative hashes use the plain scan."""
    hashes = [0, -1, 1, -2, 0, 3]
    assert group_near_duplicates(hashes, max_distance) == brute_force_groups(hashes, max_distance)


@pytest.mark.slow
def test_grouping_is_much_faster_than_all_pairs() -> None:
    """On 4,000 clustered hashes the grouping gives the reference result in a fraction of the time."""
    hashes = clustered_hashes(4000, seed=7)
    started = time.perf_counter()
    fast = group_near_duplicates(hashes, 4)
    fast_seconds = time.perf_counter() - started
    started = time.perf_counter()
    reference = brute_force_groups(hashes, 4)
    reference_seconds = time.perf_counter() - started
    assert fast == reference
    assert fast_seconds * 5 < reference_seconds


def test_segments_cut_on_change() -> None:
    """A jump larger than the threshold starts a new segment."""
    hashes = [0, 0, 1, 2**40 - 1, 2**40 - 1, 0]
    assert segment_video_frames(hashes, 2) == [range(0, 3), range(3, 5), range(5, 6)]


def test_segments_follow_slow_drift() -> None:
    """Small steps stay in one segment however far the first and last frames are apart."""
    hashes = [(1 << bits) - 1 for bits in range(0, 12)]
    assert segment_video_frames(hashes, 1) == [range(0, 12)]


@pytest.mark.parametrize(("hashes", "expected"), [([], []), ([3], [range(0, 1)])])
def test_segments_edge_cases(hashes: list[int], expected: list[range]) -> None:
    """Empty and single-frame sequences are handled."""
    assert segment_video_frames(hashes, 0) == expected


def test_segments_cover_every_frame_once() -> None:
    """Segments are contiguous and partition the sequence."""
    hashes = [0, 255, 255, 0, 0, 65535]
    segments = segment_video_frames(hashes, 0)
    assert [i for segment in segments for i in segment] == list(range(len(hashes)))


def test_dhash_keeps_the_range_of_16_bit_images() -> None:
    """Bright 16-bit images are not clipped to white, so different gradients hash differently."""
    rising = Image.new("I;16", (32, 32))
    falling = Image.new("I;16", (32, 32))
    for x in range(32):
        for y in range(32):
            rising.putpixel((x, y), 40000 + x * 500)
            falling.putpixel((x, y), 60000 - x * 500)
    assert dhash(rising) == 0
    assert dhash(falling) == (1 << 64) - 1
