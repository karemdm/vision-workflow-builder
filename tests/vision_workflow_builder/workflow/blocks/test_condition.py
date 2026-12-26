"""Tests for the Condition (gate) block and how the executor applies its signal."""

import pytest
from pydantic import ValidationError
from tests.fixtures.workflow.blocks import (
    edge,
    fan_in_registry,
    image_source,
    make_catalog,
    model_versions,
    node,
)
from tests.fixtures.workflow.detections import CONTEXT, det, value

from vision_workflow_builder.workflow.blocks.condition import Condition
from vision_workflow_builder.workflow.executor import NodeStatus, execute
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.ports import BooleanValue, DetectionsValue
from vision_workflow_builder.workflow.validation import validate_workflow

BLOCK = Condition()
ITEMS = (
    det(class_id="car", score=0.9),
    det(class_id="car", score=0.4),
    det(class_id="person", score=0.7),
)


def gate(items: tuple[object, ...], **params: object) -> bool:
    """Run the block and return its signal."""
    out = BLOCK.run({"detections": value(*items)}, BLOCK.parse_params(params), CONTEXT)["signal"]  # type: ignore[arg-type]
    assert isinstance(out, BooleanValue)
    return out.value


@pytest.mark.parametrize(
    ("params", "expected"),
    [
        ({"classes": ["car"]}, True),
        ({"classes": ["bus"]}, False),
        ({"classes": ["bus", "person"]}, True),
        ({"classes": ["car"], "min_count": 2}, True),
        ({"classes": ["car"], "min_count": 3}, False),
        ({"classes": ["car", "person"], "min_count": 3}, True),
        ({"classes": ["car"], "min_count": 2, "min_score": 0.5}, False),
        ({"classes": ["car"], "min_score": 0.9}, True),
        ({"classes": ["car"], "min_score": 0.95}, False),
    ],
)
def test_gate_value(params: dict[str, object], expected: bool) -> None:
    """The gate is true when enough detections of any chosen class reach the score threshold."""
    assert gate(ITEMS, **params) is expected


def test_no_detections_closes_the_gate() -> None:
    """Nothing detected means a false gate."""
    assert gate((), classes=["car"]) is False


@pytest.mark.parametrize(
    "params",
    [{"min_count": 0}, {"min_score": 1.5}, {"min_score": -0.1}, {"classes": "car", "x": 1}, {"other": 1}],
)
def test_invalid_params_are_refused(params: dict[str, object]) -> None:
    """Out-of-range or unknown parameters fail."""
    with pytest.raises(ValidationError):
        BLOCK.parse_params(params)  # type: ignore[arg-type]


def test_classes_are_referenced_and_at_least_one_is_required() -> None:
    """The chosen classes are the referenced ones; an empty selection is a rule violation."""
    assert BLOCK.referenced_classes(BLOCK.parse_params({"classes": ["car", "x"]})) == {"car", "x"}
    (issue,) = BLOCK.validate(BLOCK.parse_params({}), CONTEXT)
    assert issue.message == "choose at least one class"
    assert issue.params == {"param": "classes", "rule": "classes_required"}
    assert BLOCK.validate(BLOCK.parse_params({"classes": ["car"]}), CONTEXT) == []


def gated(gate_class: str) -> Workflow:
    """Build d1 -> Condition(gate_class) gating d2; Stitch joins d1 and the gated d2."""
    return Workflow(
        nodes=(
            node("in", "input@1"),
            node("cut", "slice@1", {"tile_size": 50, "overlap_ratio": 0.2}),
            node("d1", "fake_detect@1", {"box": [1, 1, 11, 11]}, ("car", "person")),
            node("gate", "condition@1", {"classes": [gate_class]}),
            node("d2", "fake_detect@1", {"box": [20, 20, 30, 30]}, ("car",)),
            node("join", "stitch@1"),
            node("nms", "nms@1"),
        ),
        edges=(
            edge("e1", "in.image", "cut.image"),
            edge("e2", "cut.tiles", "d1.tiles"),
            edge("e3", "d1.detections", "gate.detections"),
            edge("e4", "cut.tiles", "d2.tiles"),
            edge("e5", "gate.signal", "d2.when"),
            edge("e6", "d1.detections", "join.detections"),
            edge("e7", "d2.detections", "join.detections"),
            edge("e8", "cut.tiles", "join.tiles"),
            edge("e9", "join.detections", "nms.detections"),
        ),
    )


def run(workflow: Workflow) -> tuple[dict[str, NodeStatus], dict[str, str | None], DetectionsValue]:
    """Execute on a 100x60 image; return status and gate per node, and the joined detections."""
    result = execute(
        workflow,
        fan_in_registry(),
        make_catalog(),
        {"in": image_source(100, 60)},
        model_versions=model_versions(workflow),
    )
    joined = result.output("join", "detections")
    assert isinstance(joined, DetectionsValue)
    status = {entry.node_id: entry.status for entry in result.trace}
    return status, {entry.node_id: entry.skipped_by for entry in result.trace}, joined


def test_true_gate_runs_the_gated_block() -> None:
    """With the class present the gated detector runs and Stitch merges both detectors."""
    status, skipped_by, joined = run(gated("car"))
    assert status["d2"] is not NodeStatus.SKIPPED and skipped_by["d2"] is None
    assert any(item.box.as_tuple() == (20.0, 20.0, 30.0, 30.0) for item in joined.items)


def test_false_gate_skips_the_block_records_it_and_stitch_passes_the_other_input_through() -> None:
    """A false gate skips the detector, names the gate, and Stitch (policy run) keeps the other branch."""
    status, skipped_by, joined = run(gated("person"))
    assert status["d2"] is NodeStatus.SKIPPED and skipped_by["d2"] == "gate"
    assert status["join"] is not NodeStatus.SKIPPED and joined.skipped_by is None
    assert joined.items and all(item.box.as_tuple() != (20.0, 20.0, 30.0, 30.0) for item in joined.items)


def test_unknown_class_is_refused_by_workflow_validation() -> None:
    """The gate's class ids are checked against the project catalog like the class filter's."""
    issues = validate_workflow(gated("ghost"), fan_in_registry(), make_catalog())
    assert [(issue.code.value, issue.node_id) for issue in issues] == [("workflow_unknown_class", "gate")]
