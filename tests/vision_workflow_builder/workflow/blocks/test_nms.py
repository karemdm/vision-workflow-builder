"""Tests for vision_workflow_builder.workflow.blocks.nms."""

import random
import time

import pydantic
import pytest
from tests.fixtures.workflow.detections import CONTEXT, det, value

from vision_workflow_builder.workflow.blocks.nms import Nms, NmsParams, rect_of, suppress, tie_key
from vision_workflow_builder.workflow.geometry import Box, TransformChain, crop_step, resize_step
from vision_workflow_builder.workflow.ports import Detection, DetectionsValue

BLOCK = Nms()
BASE = (0, 0, 10, 10)
HALF = (5, 0, 15, 10)  # IoU with BASE is 50 / 150 = 1/3
SHIFTED = (0, 0, 10, 5)  # IoU with BASE is exactly 0.5


def kept(params: dict[str, object], *items: object) -> list[str | None]:
    """Run NMS and list the kept region ids."""
    out = BLOCK.run({"detections": value(*items)}, BLOCK.parse_params(params), CONTEXT)["detections"]  # type: ignore[arg-type]
    assert isinstance(out, DetectionsValue)
    return [item.region_id for item in out.items]


def test_empty_and_single_inputs_pass() -> None:
    """Nothing to suppress."""
    assert kept({}) == []
    assert kept({}, det(region="a")) == ["a"]


def test_higher_score_wins_and_input_order_is_kept() -> None:
    """The weaker overlapping box goes, whichever comes first; survivors keep input order."""
    low, high, far = (
        det(BASE, score=0.4, region="low"),
        det(BASE, score=0.9, region="high"),
        det((50, 50, 60, 60), region="far"),
    )
    assert kept({}, low, far, high) == ["far", "high"]


def test_iou_exactly_at_the_threshold_is_kept() -> None:
    """Only an IoU above the threshold suppresses."""
    first, second = det(BASE, score=0.9, region="a"), det(SHIFTED, score=0.8, region="b")
    assert kept({"iou_threshold": 0.5}, first, second) == ["a", "b"]
    assert kept({"iou_threshold": 0.49}, first, second) == ["a"]


def test_threshold_extremes() -> None:
    """Threshold 0 suppresses any overlap; 1 suppresses nothing, even identical boxes."""
    first, second = det(BASE, score=0.9, region="a"), det(HALF, score=0.8, region="b")
    assert kept({"iou_threshold": 0.0}, first, second) == ["a"]
    assert kept({"iou_threshold": 0.0}, first, det((10, 0, 20, 10), region="touch")) == ["a", "touch"]
    assert kept({"iou_threshold": 1.0}, first, det(BASE, region="same")) == ["a", "same"]


def test_ties_keep_the_earlier_detection() -> None:
    """Equal scores: the first in the input survives."""
    assert kept({}, det(BASE, score=0.7, region="first"), det(BASE, score=0.7, region="second")) == ["first"]


@pytest.mark.parametrize("first_to_arrive", [0, 1])
def test_equal_score_ties_do_not_depend_on_the_input_order(first_to_arrive: int) -> None:
    """Equal scores: the box with the smaller coordinates (then class) survives, whichever came first."""
    left, right = det(BASE, score=0.7, region="left"), det((1, 0, 11, 10), score=0.7, region="right")
    ordered = [left, right] if first_to_arrive == 0 else [right, left]
    assert kept({}, *ordered) == ["left"]
    car, bus = det(BASE, "car", 0.7, "car"), det(BASE, "bus", 0.7, "bus")
    ordered = [car, bus] if first_to_arrive == 0 else [bus, car]
    assert kept({"class_agnostic": True}, *ordered) == ["bus"]


def test_class_aware_versus_agnostic() -> None:
    """Different classes do not suppress each other unless class_agnostic is on."""
    car, person = det(BASE, "car", 0.9, "car"), det(BASE, "person", 0.8, "person")
    assert kept({}, car, person) == ["car", "person"]
    assert kept({"class_agnostic": True}, car, person) == ["car"]


def test_suppressed_boxes_do_not_suppress() -> None:
    """A box removed by NMS cannot remove a third box."""
    a, b, c = (
        det((0, 0, 10, 10), score=0.9, region="a"),
        det((6, 0, 16, 10), score=0.8, region="b"),
        det((12, 0, 22, 10), score=0.7, region="c"),
    )
    assert kept({"iou_threshold": 0.2}, a, b, c) == ["a", "c"]


@pytest.mark.parametrize("params", [{"iou_threshold": -0.1}, {"iou_threshold": 1.1}, {"x": 1}])
def test_bad_parameters_are_refused(params: dict[str, float]) -> None:
    """Out-of-range or unknown parameters fail validation."""
    with pytest.raises(pydantic.ValidationError):
        BLOCK.parse_params(params)


def test_boxes_of_different_frames_are_compared_in_the_original_image() -> None:
    """The same tile-frame box in two tiles does not collide; the same place in the original does."""
    tile = TransformChain((crop_step(100, 0),))
    in_tile = det(BASE, score=0.9, region="tile").model_copy(update={"transform": tile})
    same_pixels_elsewhere = det(BASE, score=0.8, region="origin")
    same_place = det((100, 0, 110, 10), score=0.7, region="dup")
    assert kept({}, in_tile, same_pixels_elsewhere, same_place) == ["tile", "origin"]


def test_scaled_frames_are_compared_in_the_original_image() -> None:
    """A half-size frame box of 5x5 covers the same original area as a 10x10 box."""
    small = det((0, 0, 5, 5), score=0.9, region="small").model_copy(
        update={"transform": TransformChain((resize_step(10, 10, 5, 5),))}
    )
    assert kept({}, small, det(BASE, score=0.8, region="big")) == ["small"]


def test_huge_boxes_outside_the_grid_still_suppress_each_other() -> None:
    """Boxes far larger than the typical one are checked against every other box."""
    specks = [det((x * 5, 0, x * 5 + 1, 1), score=0.1, region=f"s{x}") for x in range(100)]
    big, near_copy = (
        det((0, 0, 2000, 2000), score=0.9, region="big"),
        det((0, 0, 1990, 1990), score=0.8, region="copy"),
    )
    result = kept({}, *specks, near_copy, big)
    assert result[-1] == "big"
    assert "copy" not in result


def reference(items: tuple[Detection, ...], params: NmsParams) -> list[int]:
    """Brute-force greedy NMS with ``Box.iou``; returns the kept indices in input order."""
    kept: list[int] = []
    for index in sorted(range(len(items)), key=lambda i: tie_key(items[i], rect_of(items[i].box))):
        if all(
            items[index].box.iou(items[other].box) <= params.iou_threshold
            for other in kept
            if params.class_agnostic or items[other].class_id == items[index].class_id
        ):
            kept.append(index)
    return sorted(kept)


@pytest.mark.parametrize("params", [NmsParams(), NmsParams(class_agnostic=True, iou_threshold=0.3)])
def test_thousands_of_random_boxes_match_brute_force_and_stay_fast(params: NmsParams) -> None:
    """3,000 boxes (tied scores, zero-area and a few huge boxes) keep the brute-force set, under 2 s."""
    rng = random.Random(7)
    items = []
    for number in range(3000):
        x, y = rng.uniform(0, 2000), rng.uniform(0, 2000)
        side = rng.uniform(300, 900) if number % 150 == 0 else rng.uniform(0, 80)
        box = Box(x, y, x + side, y + rng.uniform(0, 80) * (number % 97 != 0))
        items.append(Detection(box=box, class_id=rng.choice("abc"), score=round(rng.random(), 2)))
    found = tuple(items)
    start = time.perf_counter()
    result = suppress(found, params)
    assert time.perf_counter() - start < 2.0
    assert list(result) == [found[index] for index in reference(found, params)]
