"""Tests for vision_workflow_builder.workflow.blocks.score_size_filter."""

import pydantic
import pytest
from tests.fixtures.workflow.detections import CONTEXT, det, value

from vision_workflow_builder.workflow.blocks.score_size_filter import ScoreSizeFilter
from vision_workflow_builder.workflow.geometry import TransformChain, resize_step
from vision_workflow_builder.workflow.ports import DetectionsValue

BLOCK = ScoreSizeFilter()


def kept(params: dict[str, float], *items: object) -> list[str | None]:
    """Run the filter and list the kept region ids."""
    out = BLOCK.run({"detections": value(*items)}, BLOCK.parse_params(params), CONTEXT)["detections"]  # type: ignore[arg-type]
    assert isinstance(out, DetectionsValue)
    return [item.region_id for item in out.items]


@pytest.mark.parametrize(
    ("params", "box", "score", "expected"),
    [
        ({}, (0, 0, 1, 1), 0.0, True),
        ({"min_score": 0.5}, (0, 0, 10, 10), 0.5, True),
        ({"min_score": 0.5}, (0, 0, 10, 10), 0.49, False),
        ({"min_width": 10}, (0, 0, 10, 20), 1.0, True),
        ({"min_width": 10}, (0, 0, 9, 20), 1.0, False),
        ({"max_width": 10}, (0, 0, 10, 20), 1.0, True),
        ({"max_width": 10}, (0, 0, 11, 20), 1.0, False),
        ({"min_height": 20}, (0, 0, 5, 19), 1.0, False),
        ({"max_height": 20}, (0, 0, 5, 20), 1.0, True),
        ({"min_area": 100}, (0, 0, 10, 10), 1.0, True),
        ({"min_area": 100}, (0, 0, 10, 9), 1.0, False),
        ({"max_area": 100}, (0, 0, 10, 10), 1.0, True),
        ({"max_area": 100}, (0, 0, 11, 10), 1.0, False),
        ({"max_area": 0, "drop_empty": False}, (5, 5, 5, 5), 1.0, True),
        ({"max_area": 0}, (5, 5, 5, 5), 1.0, False),
        ({}, (5, 5, 5, 9), 1.0, False),
        ({}, (5, 5, 9, 5), 1.0, False),
        ({"drop_empty": False}, (5, 5, 5, 5), 1.0, True),
    ],
)
def test_every_bound_is_inclusive(
    params: dict[str, float], box: tuple[float, float, float, float], score: float, expected: bool
) -> None:
    """A detection exactly on a bound is kept; past it, dropped."""
    assert kept(params, det(box, score=score, region="x")) == (["x"] if expected else [])


def test_order_is_kept_and_empty_input_is_fine() -> None:
    """Survivors keep their input order; an empty input gives an empty output."""
    items = (det(score=0.9, region="a"), det(score=0.1, region="b"), det(score=0.8, region="c"))
    assert kept({"min_score": 0.5}, *items) == ["a", "c"]
    assert kept({"min_score": 0.5}) == []


def test_inverted_ranges_are_rule_violations() -> None:
    """Each minimum above its maximum gives one issue; valid ranges give none."""
    bad = BLOCK.parse_params(
        {"min_width": 5, "max_width": 1, "min_height": 5, "max_height": 1, "min_area": 5, "max_area": 1}
    )
    assert [issue.message for issue in BLOCK.validate(bad, CONTEXT)] == [
        "min_width is above max_width",
        "min_height is above max_height",
        "min_area is above max_area",
    ]
    assert [issue.params for issue in BLOCK.validate(bad, CONTEXT)] == [
        {"param": f"min_{name}", "rule": "min_le_max"} for name in ("width", "height", "area")
    ]
    assert BLOCK.validate(BLOCK.parse_params({"min_width": 1, "max_width": 1}), CONTEXT) == []


@pytest.mark.parametrize("params", [{"min_score": 1.1}, {"min_width": -1}, {"unknown": 1}])
def test_bad_parameters_are_refused(params: dict[str, float]) -> None:
    """Out-of-range or unknown parameters fail validation."""
    with pytest.raises(pydantic.ValidationError):
        BLOCK.parse_params(params)


@pytest.mark.parametrize(("measure_in", "expected"), [("original", ["x"]), ("box", []), (None, ["x"])])
def test_sizes_are_measured_in_the_chosen_frame(measure_in: str | None, expected: list[str]) -> None:
    """A 10x10 box in a half-size frame is 20x20 (area 400) in the original; original is the default."""
    half = TransformChain((resize_step(100, 100, 50, 50),))
    item = det((0, 0, 10, 10), region="x").model_copy(update={"transform": half})
    params: dict[str, object] = {"min_area": 300, "min_width": 15, "min_height": 15}
    if measure_in is not None:
        params["measure_in"] = measure_in
    assert kept(params, item) == expected  # type: ignore[arg-type]
