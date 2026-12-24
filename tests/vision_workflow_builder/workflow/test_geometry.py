"""Tests for vision_workflow_builder.workflow.geometry: golden numbers computed by hand and round trips."""

import itertools
import math
import random
from fractions import Fraction

import pytest

from vision_workflow_builder.workflow.errors import WorkflowErrorCode
from vision_workflow_builder.workflow.geometry import (
    IDENTITY,
    IDENTITY_CHAIN,
    Affine,
    Box,
    GeometryError,
    TransformChain,
    clip_polygon,
    crop_step,
    cut_sides,
    hflip_step,
    is_cut_by_tile,
    letterbox_layout,
    map_box,
    pad_step,
    polygon_area,
    resize_step,
    round_half_up,
    tile_grid,
    tile_starts,
    vflip_step,
)
from vision_workflow_builder.workflow.hashing import hash_json

# --- rounding and matrices ----------------------------------------------------------------------


@pytest.mark.parametrize(("value", "expected"), [(2.5, 3), (3.5, 4), (-2.5, -2), (0.49, 0), (1.0, 1)])
def test_round_half_up_never_rounds_to_even(value: float, expected: int) -> None:
    """Halves always go up, unlike the built-in banker's rounding."""
    assert round_half_up(value) == expected


def test_affine_then_applies_left_first() -> None:
    """``a.then(b)`` maps a point through ``a`` and then ``b``."""
    shift, scale = Affine(c=10.0), Affine(a=2.0, e=2.0)
    assert shift.then(scale).apply((1.0, 1.0)) == (22.0, 2.0)
    assert scale.then(shift).apply((1.0, 1.0)) == (12.0, 2.0)


def test_affine_inverse_of_rotation() -> None:
    """A 90 degree rotation plus translation inverts exactly."""
    rotation = Affine(0.0, -1.0, 5.0, 1.0, 0.0, -3.0)
    assert rotation.then(rotation.inverse()).is_close(IDENTITY)
    assert rotation.inverse().apply(rotation.apply((2.0, 7.0))) == pytest.approx((2.0, 7.0))


def test_singular_affine_cannot_be_inverted() -> None:
    """A matrix that collapses the plane is refused with a coded error."""
    with pytest.raises(GeometryError) as caught:
        Affine(a=0.0, e=0.0).inverse()
    assert caught.value.code is WorkflowErrorCode.DEGENERATE_TRANSFORM


def test_affine_rejects_non_finite_and_wrong_length() -> None:
    """NaN coefficients and short sequences are invalid geometry."""
    with pytest.raises(GeometryError) as caught:
        Affine(a=math.nan)
    assert caught.value.code is WorkflowErrorCode.INVALID_GEOMETRY
    with pytest.raises(GeometryError):
        Affine.from_sequence([1.0, 2.0])
    assert Affine.from_sequence([1, 0, 3, 0, 1, 4]) == Affine(c=3.0, f=4.0)
    assert Affine(a=2.0, e=3.0).determinant == 6.0


# --- golden transforms --------------------------------------------------------------------------


def test_golden_crop_then_resize_point() -> None:
    """Crop at (100, 50), resize 200x100 -> 100x50: (10, 20) comes from (120, 90)."""
    chain = TransformChain((crop_step(100, 50), resize_step(200, 100, 100, 50)))
    assert chain.point_to_original((10.0, 20.0)) == pytest.approx((120.0, 90.0))
    assert chain.forward().apply((120.0, 90.0)) == pytest.approx((10.0, 20.0))


def test_golden_pad_step() -> None:
    """Padding 7 left and 3 top moves the origin to (7, 3)."""
    assert pad_step(7, 3).apply((0.0, 0.0)) == (7.0, 3.0)


def test_golden_letterbox_landscape() -> None:
    """1000x500 into 640x640: scale 0.64, 640x320, 160 pixels of padding on top."""
    layout = letterbox_layout(1000, 500, 640, 640)
    assert (layout.scaled_width, layout.scaled_height, layout.left, layout.top) == (640, 320, 0, 160)
    chain = TransformChain(layout.steps)
    assert chain.point_to_original((0.0, 160.0)) == pytest.approx((0.0, 0.0))
    assert chain.point_to_original((640.0, 480.0)) == pytest.approx((1000.0, 500.0))
    box = chain.box_to_original(Box(64, 192, 128, 224))
    assert box is not None
    assert box.as_tuple() == pytest.approx((100.0, 50.0, 200.0, 100.0))


def test_golden_letterbox_rounds_half_up() -> None:
    """8x5 into 4x4: scale 0.5 gives a height of 2.5, rounded up to 3, padding 0 on top."""
    layout = letterbox_layout(8, 5, 4, 4)
    assert (layout.scaled_width, layout.scaled_height, layout.left, layout.top) == (4, 3, 0, 0)
    assert layout.steps[0] == Affine(a=0.5, e=0.6)


def test_golden_letterbox_odd_padding_goes_right_and_bottom() -> None:
    """333x100 into 640x640: height 192.19 -> 192, padding 448 split 224/224; 5 into 8 splits 1/2."""
    layout = letterbox_layout(333, 100, 640, 640)
    assert (layout.scaled_width, layout.scaled_height, layout.top) == (640, 192, 224)
    portrait = letterbox_layout(5, 10, 8, 10)
    assert (portrait.scaled_width, portrait.left) == (5, 1)


def test_golden_flips() -> None:
    """A horizontal flip of a 100-wide image maps [10, 30) to [70, 90); a vertical one mirrors y."""
    assert map_box(hflip_step(100), Box(10, 0, 30, 5)).as_tuple() == (70.0, 0.0, 90.0, 5.0)
    assert map_box(vflip_step(50), Box(0, 10, 5, 20)).as_tuple() == (0.0, 30.0, 5.0, 40.0)


def test_golden_tile_then_flip_back_to_original() -> None:
    """Tile at x=512, flipped (640 wide): [0, 10) in the tile is [1142, 1152) in the original."""
    chain = TransformChain((crop_step(512, 0), hflip_step(640)))
    box = chain.box_to_original(Box(0, 0, 10, 10))
    assert box is not None
    assert box.as_tuple() == pytest.approx((1142.0, 0.0, 1152.0, 10.0))


def test_box_to_original_clips_to_image() -> None:
    """A box crossing the image border is clipped; one fully outside disappears."""
    chain = TransformChain((crop_step(900, 600),))
    clipped = chain.box_to_original(Box(50, 50, 150, 150), clip_to=(1000, 700))
    assert clipped == Box(950, 650, 1000, 700)
    assert chain.box_to_original(Box(200, 200, 300, 300), clip_to=(1000, 700)) is None


def test_box_from_original_maps_forward() -> None:
    """A box of the original lands in the tile frame."""
    chain = TransformChain((crop_step(100, 100), resize_step(10, 10, 20, 20)))
    assert chain.box_from_original(Box(100, 100, 105, 110)).as_tuple() == (0.0, 0.0, 10.0, 20.0)


def test_chain_json_round_trip_and_helpers() -> None:
    """Chains serialise to six-number lists, extend and detect the identity."""
    chain = TransformChain((crop_step(1, 2),))
    assert chain.to_json() == [[1.0, 0.0, -1.0, 0.0, 1.0, -2.0]]
    assert TransformChain.from_json(chain.to_json()) == chain
    assert chain.extend(TransformChain((pad_step(1, 2),))).is_identity
    assert IDENTITY_CHAIN.is_identity
    assert not chain.is_identity
    assert chain.then(pad_step(1, 2)).steps[1] == pad_step(1, 2)


def test_resize_and_letterbox_refuse_non_positive_sizes() -> None:
    """Zero sizes are invalid geometry."""
    with pytest.raises(GeometryError):
        resize_step(0, 10, 10, 10)
    with pytest.raises(GeometryError):
        letterbox_layout(10, 10, 0, 10)


# --- boxes --------------------------------------------------------------------------------------


def test_box_measures_and_overlaps() -> None:
    """Width, height, area, intersection, IoU and intersection over the smaller box."""
    first, second = Box(0, 0, 10, 10), Box(5, 0, 15, 10)
    assert (first.width, first.height, first.area) == (10.0, 10.0, 100.0)
    assert first.intersection(second) == Box(5, 0, 10, 10)
    assert first.iou(second) == pytest.approx(50 / 150)
    piece = Box(0, 0, 2, 10)
    assert first.intersection_over_smaller(piece) == 1.0
    assert first.iou(Box(20, 20, 30, 30)) == 0.0
    assert first.intersection_over_smaller(Box(10, 0, 20, 10)) == 0.0


@pytest.mark.parametrize(
    ("first", "second", "expected"),
    [
        ((0, 0, 10, 10), (0, 0, 10, 10), 1.0),
        ((0, 0, 10, 10), (10, 0, 20, 10), 0.0),
        ((0, 0, 10, 10), (10, 10, 20, 20), 0.0),
        ((0, 0, 10, 10), (30, 30, 40, 40), 0.0),
        ((0, 0, 10, 10), (2, 2, 7, 7), 0.25),
        ((0, 0, 10, 10), (5, 5, 5, 5), 0.0),
        ((5, 5, 5, 5), (5, 5, 5, 5), 0.0),
        ((0, 0, 10, 10), (5, 0, 15, 10), 50 / 150),
    ],
)
def test_box_iou_is_symmetric_and_handles_degenerate_boxes(
    first: tuple[float, ...], second: tuple[float, ...], expected: float
) -> None:
    """Identical, touching, disjoint, contained and zero-area boxes, in both argument orders."""
    assert Box(*first).iou(Box(*second)) == pytest.approx(expected)
    assert Box(*second).iou(Box(*first)) == pytest.approx(expected)


def test_box_rejects_inverted_and_bad_sequences() -> None:
    """Inverted boxes and wrong lengths are refused; touching boxes do not intersect."""
    with pytest.raises(GeometryError):
        Box(5, 0, 1, 1)
    with pytest.raises(GeometryError):
        Box.from_sequence([1, 2, 3])
    assert Box.from_sequence([0, 0, 1, 1]) == Box(0, 0, 1, 1)
    assert Box(0, 0, 1, 1).intersection(Box(1, 0, 2, 1)) is None


@pytest.mark.parametrize(
    ("box", "bounds"),
    [
        (Box(0.5, 0.5, 2.5, 2.4), (0, 0, 2, 2)),
        (Box(0.6, 0.0, 2.6, 1.0), (1, 0, 3, 1)),
        (Box(0.0, 0.0, 0.5, 0.5), (0, 0, 0, 0)),
        (Box(0.0, 0.0, 0.51, 0.51), (0, 0, 1, 1)),
    ],
)
def test_pixel_bounds_use_pixel_centres(box: Box, bounds: tuple[int, int, int, int]) -> None:
    """A pixel belongs to a box when its centre is inside the half-open box."""
    assert box.pixel_bounds() == bounds


# --- polygons -----------------------------------------------------------------------------------


def test_polygon_area_and_clip_to_image() -> None:
    """A square crossing the corner keeps its quarter inside; one outside vanishes."""
    square = ((-5.0, -5.0), (5.0, -5.0), (5.0, 5.0), (-5.0, 5.0))
    assert polygon_area(square) == 100.0
    clipped = clip_polygon(square, Box(0, 0, 10, 10))
    assert polygon_area(clipped) == pytest.approx(25.0)
    assert set(clipped) == {(0.0, 0.0), (5.0, 0.0), (5.0, 5.0), (0.0, 5.0)}
    assert clip_polygon(((20.0, 20.0), (30.0, 20.0), (30.0, 30.0)), Box(0, 0, 10, 10)) == ()
    assert clip_polygon(((0.0, 0.0), (1.0, 1.0)), Box(0, 0, 10, 10)) == ()


def test_polygon_clip_to_tile_cuts_triangle() -> None:
    """A triangle cut by the right side of a tile gains the crossing points."""
    triangle = ((0.0, 0.0), (20.0, 0.0), (0.0, 20.0))
    clipped = clip_polygon(triangle, Box(0, 0, 10, 30))
    assert polygon_area(clipped) == pytest.approx(150.0)


def test_polygon_to_original_with_and_without_clip() -> None:
    """Polygons follow the chain; clipping keeps the part inside the original image."""
    chain = TransformChain((crop_step(90, 0),))
    triangle = ((0.0, 0.0), (20.0, 0.0), (0.0, 10.0))
    assert chain.polygon_to_original(triangle) == ((90.0, 0.0), (110.0, 0.0), (90.0, 10.0))
    clipped = chain.polygon_to_original(triangle, clip_to=(100, 100))
    assert max(x for x, _ in clipped) == 100.0


# --- tiling (edge cases kept from karemdm/activelabel) -------------------------------------------


@pytest.mark.parametrize(
    ("size", "tile", "overlap", "starts"),
    [
        (1000, 640, 0.2, (0, 360)),
        (2000, 640, 0.2, (0, 512, 1024, 1360)),
        (640, 640, 0.2, (0,)),
        (300, 640, 0.2, (0,)),
        (1000, 640, 0.0, (0, 360)),
        (12, 5, 0.5, (0, 3, 6, 7)),
        (11, 5, 0.99, (*range(6), 6)),
        (60, 25, 0.34, (0, 17, 34, 35)),
    ],
)
def test_tile_starts(size: int, tile: int, overlap: float, starts: tuple[int, ...]) -> None:
    """Tiles advance by the rounded step and the last one ends on the far edge."""
    assert tile_starts(size, tile, overlap) == starts


@pytest.mark.parametrize(("size", "tile", "overlap"), [(0, 5, 0.1), (5, 0, 0.1), (5, 5, 1.0), (5, 5, -0.1)])
def test_tile_starts_refuses_bad_settings(size: int, tile: int, overlap: float) -> None:
    """Sizes must be positive and the overlap in [0, 1)."""
    with pytest.raises(GeometryError):
        tile_starts(size, tile, overlap)


def test_tile_grid_row_by_row_and_small_image() -> None:
    """Tiles go row by row; an image smaller than a tile is one tile as large as the image."""
    assert tile_grid(1000, 700, 640, 640, 0.2) == (
        Box(0, 0, 640, 640),
        Box(360, 0, 1000, 640),
        Box(0, 60, 640, 700),
        Box(360, 60, 1000, 700),
    )
    assert tile_grid(300, 200, 640, 640, 0.2) == (Box(0, 0, 300, 200),)


def test_every_tile_is_whole_and_inside() -> None:
    """Every tile of a large image has the tile size and lies inside the image."""
    for tile in tile_grid(2001, 1503, 640, 512, 0.25):
        assert (tile.width, tile.height) == (640, 512)
        assert tile.x1 <= 2001 and tile.y1 <= 1503


def test_is_cut_by_tile() -> None:
    """Only inner tile sides cut; the image border never does."""
    width, height = 2000, 640
    middle = Box(512, 0, 1152, 640)
    assert is_cut_by_tile(Box(513, 10, 600, 50), middle, width, height)
    assert is_cut_by_tile(Box(1000, 10, 1151, 50), middle, width, height)
    assert not is_cut_by_tile(Box(600, 10, 700, 50), middle, width, height)
    first = Box(0, 0, 640, 640)
    assert not is_cut_by_tile(Box(0.5, 0.5, 100, 639.5), first, width, height)
    last = Box(1360, 0, 2000, 640)
    assert not is_cut_by_tile(Box(1900, 10, 1999, 50), last, width, height)
    lower = Box(0, 100, 640, 640)
    assert is_cut_by_tile(Box(10, 101, 50, 200), lower, width, 1000)
    assert is_cut_by_tile(Box(10, 300, 50, 639), lower, width, 1000)


def test_cut_sides_tell_which_inner_side_is_touched() -> None:
    """Each side is reported on its own; sides on the image border are never cut."""
    lower = Box(100, 100, 300, 300)
    assert cut_sides(Box(101, 150, 200, 250), lower, 1000, 1000) == (True, False, False, False)
    assert cut_sides(Box(150, 101, 250, 200), lower, 1000, 1000) == (False, True, False, False)
    assert cut_sides(Box(150, 150, 299, 299), lower, 1000, 1000) == (False, False, True, True)
    assert cut_sides(Box(150, 150, 299, 299), lower, 300, 300) == (False, False, False, False)


# --- property-style round trips -----------------------------------------------------------------


def random_step(rng: random.Random) -> Affine:
    """Draw a random invertible step of the kinds the engine uses.

    Args:
        rng: Seeded random generator.

    Returns:
        A crop, pad, resize or flip step.
    """
    choice = rng.randrange(5)
    if choice == 0:
        return crop_step(rng.uniform(0, 2000), rng.uniform(0, 2000))
    if choice == 1:
        return pad_step(rng.randint(0, 64), rng.randint(0, 64))
    if choice == 2:
        return resize_step(
            rng.randint(1, 4000), rng.randint(1, 4000), rng.randint(1, 4000), rng.randint(1, 4000)
        )
    if choice == 3:
        return hflip_step(rng.randint(1, 4000))
    return vflip_step(rng.randint(1, 4000))


@pytest.mark.parametrize("seed", range(20))
def test_chain_then_inverse_is_identity(seed: int) -> None:
    """For random chains, forward then back is the identity, for matrices, points and boxes."""
    rng = random.Random(seed)
    for _ in range(25):
        chain = TransformChain(tuple(random_step(rng) for _ in range(rng.randint(1, 6))))
        assert chain.forward().then(chain.to_original()).is_close(IDENTITY, 1e-6)
        point = (rng.uniform(-100, 3000), rng.uniform(-100, 3000))
        assert chain.point_to_original(chain.forward().apply(point)) == pytest.approx(point, abs=1e-6)
        x0, y0 = rng.uniform(0, 1000), rng.uniform(0, 1000)
        box = Box(x0, y0, x0 + rng.uniform(0, 500), y0 + rng.uniform(0, 500))
        back = chain.box_to_original(chain.box_from_original(box))
        assert back is not None
        assert back.as_tuple() == pytest.approx(box.as_tuple(), abs=1e-6)


def test_letterbox_matches_exact_rounding() -> None:
    """Every size pair up to 60x60 into these canvases matches the exact rational answer, rounded half up.

    The range holds exact halves that float scaling rounded down, such as 10x45 into 7x32 (31.5 -> 32).
    """
    for src_w, src_h, dst_w, dst_h in itertools.product(range(1, 61), range(1, 61), (7, 32, 40), (9, 32, 40)):
        scale = min(Fraction(dst_w, src_w), Fraction(dst_h, src_h))
        expected_w = min(dst_w, max(1, math.floor(src_w * scale + Fraction(1, 2))))
        expected_h = min(dst_h, max(1, math.floor(src_h * scale + Fraction(1, 2))))
        layout = letterbox_layout(src_w, src_h, dst_w, dst_h)
        assert (layout.scaled_width, layout.scaled_height) == (expected_w, expected_h)


def test_tile_grid_refuses_too_many_tiles() -> None:
    """A tile far too small for the image is refused instead of producing millions of boxes."""
    with pytest.raises(GeometryError, match="tiles exceed"):
        tile_grid(1000, 1000, 1, 1, 0.0)


def test_zero_is_always_positive_zero_so_equal_chains_hash_alike() -> None:
    """``-0.0`` and ints are coerced, so equal geometry serialises to the same JSON."""
    assert hash_json(TransformChain((crop_step(0, 0),)).to_json()) == hash_json(
        TransformChain((pad_step(0, 0),)).to_json()
    )
    assert math.copysign(1.0, crop_step(0, 0).c) == 1.0
    assert hash_json(Affine(1, 0, 0, 0, 1, 0).as_tuple()) == hash_json(IDENTITY.as_tuple())
    assert hash_json(Box(0, 0, 4, 2).as_tuple()) == hash_json(Box(-0.0, 0.0, 4.0, 2.0).as_tuple())
    assert all(
        isinstance(value, float)
        for value in (*Affine(1, 0, 0, 0, 1, 0).as_tuple(), *Box(0, 0, 1, 1).as_tuple())
    )


def test_heavy_downscale_chain_inverts_but_singular_matrices_do_not() -> None:
    """The determinant limit is relative to the matrix size, not absolute."""
    chain = TransformChain((resize_step(10**6, 10**6, 1, 1), resize_step(10, 10, 1, 1)))
    assert chain.forward().determinant == pytest.approx(1e-14)
    assert chain.point_to_original((0.5, 0.5)) == pytest.approx((5e6, 5e6))
    for singular in (Affine(1e-9, 2e-9, 0, 2e-9, 4e-9, 0), Affine(a=1.0, e=0.0), Affine(a=0.0, e=0.0)):
        with pytest.raises(GeometryError) as caught:
            singular.inverse()
        assert caught.value.code is WorkflowErrorCode.DEGENERATE_TRANSFORM
