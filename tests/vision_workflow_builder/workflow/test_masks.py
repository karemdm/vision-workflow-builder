"""Tests for vision_workflow_builder.workflow.masks."""

import pytest

from vision_workflow_builder.workflow.geometry import IDENTITY_CHAIN, crop_step, resize_step
from vision_workflow_builder.workflow.masks import encode_runs, flatten, merge_runs, reproject_mask
from vision_workflow_builder.workflow.ports import RleMask


def mask_of(*rows: str) -> RleMask:
    """Build a mask from rows of ``#`` (foreground) and ``.`` (background)."""
    return RleMask.from_rows([[char == "#" for char in row] for row in rows])


def picture(mask: RleMask) -> tuple[str, ...]:
    """Draw a mask as rows of ``#`` and ``.``."""
    return tuple("".join("#" if pixel else "." for pixel in row) for row in mask.to_rows())


def test_an_identity_chain_at_the_same_size_returns_the_mask_itself() -> None:
    """Nothing to warp: the same mask object comes back."""
    mask = mask_of("#.", ".#")
    assert reproject_mask(mask, IDENTITY_CHAIN, 2, 2) is mask


def test_a_crop_mask_lands_at_the_crop_offset_of_the_original() -> None:
    """A mask over a crop frame is moved by the crop offset into a full-size mask."""
    chain = IDENTITY_CHAIN.then(crop_step(3, 2))
    out = reproject_mask(mask_of("##", "#."), chain, 8, 5)
    assert (out.width, out.height) == (8, 5)
    assert picture(out) == ("........", "........", "...##...", "...#....", "........")


def test_a_resized_frame_is_expanded_by_nearest_neighbour() -> None:
    """A mask over a half-size frame covers 2x2 original pixels per mask pixel."""
    chain = IDENTITY_CHAIN.then(resize_step(6, 4, 3, 2))
    out = reproject_mask(mask_of("#..", "..#"), chain, 6, 4)
    assert picture(out) == ("##....", "##....", "....##", "....##")


def test_the_part_of_a_mask_outside_the_image_is_cut_and_runs_across_rows_are_joined() -> None:
    """Pixels beyond the original image are dropped; full rows make one run."""
    chain = IDENTITY_CHAIN.then(crop_step(-1, 1))
    out = reproject_mask(mask_of("###", "###"), chain, 2, 3)
    assert picture(out) == ("..", "##", "##")
    assert out.counts == (2, 4)


@pytest.mark.parametrize(
    "mask", [mask_of("...", "..."), mask_of("##")], ids=["empty mask", "mask far outside the image"]
)
def test_a_mask_without_pixels_in_the_image_is_all_background(mask: RleMask) -> None:
    """Nothing left to draw: an empty mask of the original size."""
    chain = IDENTITY_CHAIN.then(crop_step(-50, 0)) if mask.area else IDENTITY_CHAIN.then(crop_step(1, 1))
    out = reproject_mask(mask, chain, 4, 4)
    assert (out.width, out.height, out.area) == (4, 4, 0)


def test_helpers_decode_encode_and_merge() -> None:
    """Flatten, encode_runs and merge_runs agree with the RLE form."""
    assert bytes(flatten(mask_of("#.", ".#"))) == bytes([1, 0, 0, 1])
    assert encode_runs([(1, 3)], 5) == (1, 2, 2)
    assert encode_runs([], 5) == ()
    assert merge_runs([(0, 2), (2, 4), (6, 7)]) == [(0, 4), (6, 7)]
