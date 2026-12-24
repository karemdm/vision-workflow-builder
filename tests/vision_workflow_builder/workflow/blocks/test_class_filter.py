"""Tests for vision_workflow_builder.workflow.blocks.class_filter."""

import pytest
from tests.fixtures.workflow.detections import CONTEXT, det, value

from vision_workflow_builder.workflow.blocks.class_filter import ClassFilter
from vision_workflow_builder.workflow.ports import DetectionsValue

BLOCK = ClassFilter()
ITEMS = (det(class_id="car", region="a"), det(class_id="person", region="b"), det(class_id="car", region="c"))


def apply(mode: str, classes: list[str], *items: object) -> list[str | None]:
    """Run the filter and list the kept region ids."""
    params = BLOCK.parse_params({"classes": classes, "mode": mode})
    out = BLOCK.run({"detections": value(*items)}, params, CONTEXT)["detections"]  # type: ignore[arg-type]
    assert isinstance(out, DetectionsValue)
    return [item.region_id for item in out.items]


@pytest.mark.parametrize(
    ("mode", "classes", "expected"),
    [
        ("keep", ["car"], ["a", "c"]),
        ("drop", ["car"], ["b"]),
        ("keep", ["bus"], []),
        ("drop", ["bus"], ["a", "b", "c"]),
        ("keep", ["car", "person"], ["a", "b", "c"]),
    ],
)
def test_keep_and_drop_keep_input_order(mode: str, classes: list[str], expected: list[str]) -> None:
    """Keep passes the chosen classes, drop passes the rest, in input order."""
    assert apply(mode, classes, *ITEMS) == expected


def test_empty_input_gives_empty_output() -> None:
    """No detections in, none out."""
    assert apply("keep", ["car"]) == []


def test_classes_flow_through_the_catalog_rules() -> None:
    """Keep narrows the class set, drop removes from it, and both refer to the chosen classes."""
    keep, drop = (BLOCK.parse_params({"classes": ["car", "x"], "mode": mode}) for mode in ("keep", "drop"))
    assert BLOCK.output_classes(keep, CONTEXT) == {"car"}
    assert BLOCK.output_classes(drop, CONTEXT) == {"person", "bus"}
    assert BLOCK.referenced_classes(keep) == {"car", "x"}


def test_empty_selection_is_a_rule_violation() -> None:
    """At least one class must be chosen."""
    assert BLOCK.validate(BLOCK.parse_params({}), CONTEXT)[0].message == "choose at least one class"
    assert BLOCK.validate(BLOCK.parse_params({"classes": ["car"]}), CONTEXT) == []
