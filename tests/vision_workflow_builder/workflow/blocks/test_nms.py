"""Tests for vision_workflow_builder.workflow.blocks.nms."""

import pydantic
import pytest
from tests.fixtures.workflow.detections import CONTEXT, det, value

from vision_workflow_builder.workflow.blocks.nms import Nms
from vision_workflow_builder.workflow.ports import DetectionsValue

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
