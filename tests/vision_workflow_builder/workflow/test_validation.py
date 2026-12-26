"""Tests for vision_workflow_builder.workflow.validation."""

import pytest
from tests.fixtures.workflow.blocks import (
    cascade_workflow,
    edge,
    fan_in_registry,
    fan_in_workflow,
    gated_workflow,
    make_catalog,
    make_registry,
    node,
)

from vision_workflow_builder.workflow.errors import (
    ValidationIssue,
    WorkflowErrorCode,
    WorkflowValidationError,
)
from vision_workflow_builder.workflow.graph import Edge, Node, Workflow
from vision_workflow_builder.workflow.validation import analyze_workflow, ensure_valid, validate_workflow

Code = WorkflowErrorCode


def issues_of(workflow: Workflow) -> list[ValidationIssue]:
    """Validate with the fake registry and catalog.

    Args:
        workflow: Workflow to check.

    Returns:
        The issues.
    """
    return validate_workflow(workflow, make_registry(), make_catalog())


def summary(issues: list[ValidationIssue]) -> list[tuple[str, str | None, str | None, str | None]]:
    """Reduce issues to code and location.

    Args:
        issues: Issues to reduce.

    Returns:
        ``(code, node_id, edge_id, port)`` per issue.
    """
    return [(issue.code.value, issue.node_id, issue.edge_id, issue.port) for issue in issues]


def changed(workflow: Workflow, nodes: tuple[Node, ...] = (), edges: tuple[Edge, ...] = ()) -> Workflow:
    """Append nodes and edges to a workflow.

    Args:
        workflow: Base workflow.
        nodes: Nodes to add.
        edges: Edges to add.

    Returns:
        The new workflow.
    """
    return Workflow(nodes=workflow.nodes + nodes, edges=workflow.edges + edges)


def test_templates_are_valid() -> None:
    """The cascade and gated templates have no issues; classes propagate."""
    assert issues_of(cascade_workflow()) == []
    assert issues_of(gated_workflow()) == []
    analysis = ensure_valid(cascade_workflow(), make_registry(), make_catalog())
    assert analysis.is_valid
    assert analysis.classes["stitch"] == frozenset({"vehicle", "person"})
    assert analysis.classes["filter"] == frozenset({"person"})
    assert analysis.classes["cls"] == frozenset({"car", "truck", "bus"})
    assert analysis.classes["out"] == frozenset({"vehicle", "person", "car", "truck", "bus"})


def test_duplicate_ids_unknown_blocks_and_bad_params() -> None:
    """Duplicated ids, unregistered blocks and invalid parameters are each reported on their node."""
    workflow = changed(
        cascade_workflow(),
        nodes=(
            node("in", "image_input@1"),
            node("ghost", "ghost@1"),
            node("bad", "slice@1", {"tile_size": -1}),
        ),
        edges=(edge("e1", "in.image", "bad.image"), edge("e10", "in.image", "bad.image")),
    )
    assert summary(issues_of(workflow)) == [
        ("workflow_duplicate_node_id", "in", None, None),
        ("workflow_unknown_block", "ghost", None, None),
        ("workflow_invalid_params", "bad", None, None),
        ("workflow_duplicate_edge_id", None, "e1", None),
    ]


@pytest.mark.parametrize(
    ("extra", "expected"),
    [
        (edge("x", "nowhere.image", "slice.image"), ("workflow_unknown_node", None, "x", None)),
        (edge("x", "in.nope", "crop.image"), ("workflow_unknown_port", "in", "x", "nope")),
        (edge("x", "in.image", "crop.nope"), ("workflow_unknown_port", "crop", "x", "nope")),
        (edge("x", "in.image", "out.detections"), ("workflow_kind_mismatch", "out", "x", "detections")),
        (edge("x", "in.image", "crop.image"), ("workflow_input_already_connected", "crop", "x", "image")),
        (edge("x", "in.image", "out.when"), ("workflow_kind_mismatch", "out", "x", "when")),
    ],
)
def test_edge_problems(extra: Edge, expected: tuple[str, str | None, str | None, str | None]) -> None:
    """Each kind of bad edge is reported with its edge id, node and port."""
    assert summary(issues_of(changed(cascade_workflow(), edges=(extra,)))) == [expected]


def test_edges_touching_unknown_blocks_are_not_rechecked() -> None:
    """Only the unknown block is reported, not its edges."""
    workflow = changed(
        cascade_workflow(), nodes=(node("ghost", "ghost@1"),), edges=(edge("x", "ghost.o", "out.when"),)
    )
    assert summary(issues_of(workflow)) == [("workflow_unknown_block", "ghost", None, None)]


def test_adapter_lets_instances_feed_detections() -> None:
    """An instances output connects to a detections input."""
    workflow = Workflow(
        nodes=(
            node("in", "image_input@1"),
            node("seg", "fake_segment@1", class_set=("car",)),
            node("out", "report@1"),
        ),
        edges=(edge("e1", "in.image", "seg.image"), edge("e2", "seg.instances", "out.detections")),
    )
    assert issues_of(workflow) == []


def test_required_inputs_missing() -> None:
    """Unconnected required inputs are reported; optional ones are not."""
    workflow = Workflow(nodes=(node("in", "image_input@1"), node("crop", "crop@1"), node("out", "report@1")))
    assert summary(issues_of(workflow)) == [
        ("workflow_required_input_missing", "crop", None, "image"),
        ("workflow_required_input_missing", "crop", None, "detections"),
        ("workflow_required_input_missing", "out", None, "detections"),
    ]


def test_cycle_is_reported_and_stops_class_checks() -> None:
    """A cycle is reported with its closing edge; class propagation is skipped."""
    workflow = Workflow(
        nodes=(node("a", "stitch@1"), node("b", "class_filter@1", {"classes": ["car"]})),
        edges=(edge("ab", "a.detections", "b.detections"), edge("ba", "b.detections", "a.detections")),
    )
    analysis = analyze_workflow(workflow, make_registry(), make_catalog())
    assert summary(analysis.issues) == [("workflow_cycle", "a", "ba", None)]
    assert analysis.order == ()
    assert analysis.classes == {}


@pytest.mark.parametrize(
    ("class_set", "codes"),
    [
        (None, ["workflow_empty_class_set"]),
        ((), ["workflow_empty_class_set"]),
        (("car", "car"), ["workflow_duplicate_class"]),
        (("car", "zebra"), ["workflow_unknown_class"]),
        ((None, None), ["workflow_empty_class_set"]),
        (("car", None, "car"), ["workflow_duplicate_class"]),
        ((None, "zebra"), ["workflow_unknown_class"]),
        (("car", None, "bus"), []),
    ],
)
def test_model_slot_class_sets(class_set: tuple[str | None, ...] | None, codes: list[str]) -> None:
    """A model slot needs one or more distinct catalog classes; ``None`` entries are skipped."""
    workflow = Workflow(
        nodes=(
            node("in", "image_input@1"),
            node("slice", "slice@1"),
            node("det", "fake_detect@1", class_set=class_set),
        ),
        edges=(edge("e1", "in.image", "slice.image"), edge("e2", "slice.tiles", "det.tiles")),
    )
    issues = issues_of(workflow)
    assert [issue.code.value for issue in issues] == codes
    assert all(issue.node_id == "det" for issue in issues)


def test_class_set_on_non_slot_block() -> None:
    """Only model slots own class sets."""
    workflow = Workflow(nodes=(node("in", "image_input@1", class_set=("car",)),))
    assert summary(issues_of(workflow)) == [("workflow_unexpected_class_set", "in", None, None)]


def test_referenced_classes_must_exist_and_reach_the_node() -> None:
    """A filter on a class outside the catalog or not produced upstream is reported."""
    base = cascade_workflow()
    nodes = tuple(
        item.model_copy(update={"params": {"classes": ["car", "zebra"]}}) if item.id == "filter" else item
        for item in base.nodes
    )
    issues = issues_of(Workflow(nodes=nodes, edges=base.edges))
    assert summary(issues) == [
        ("workflow_unknown_class", "filter", None, None),
        ("workflow_class_not_in_upstream", "filter", None, None),
    ]
    assert "'car'" in issues[1].message


def test_block_rules_get_the_node_id() -> None:
    """A block's own rule is reported on its node (an empty filter)."""
    base = cascade_workflow()
    nodes = tuple(
        item.model_copy(update={"params": {"classes": []}}) if item.id == "filter" else item
        for item in base.nodes
    )
    assert summary(issues_of(Workflow(nodes=nodes, edges=base.edges))) == [
        ("workflow_block_rule", "filter", None, "detections")
    ]


def test_invalid_params_still_propagate_classes() -> None:
    """A node with bad parameters forwards its inputs' classes so later checks stay meaningful."""
    base = cascade_workflow()
    nodes = tuple(
        item.model_copy(update={"params": {"tile_size": 0}}) if item.id == "slice" else item
        for item in base.nodes
    )
    analysis = analyze_workflow(Workflow(nodes=nodes, edges=base.edges), make_registry(), make_catalog())
    assert [issue.code for issue in analysis.issues] == [Code.INVALID_PARAMS]
    assert "tile_size" in analysis.issues[0].message
    assert analysis.issues[0].params == {"param": "tile_size"}
    assert analysis.classes["slice"] == frozenset()
    assert analysis.classes["det"] == frozenset({"vehicle", "person"})


def test_ensure_valid_raises_with_every_issue() -> None:
    """Invalid workflows raise a validation error carrying all issues."""
    workflow = Workflow(nodes=(node("a", "ghost@1"), node("b", "ghost@2")))
    with pytest.raises(WorkflowValidationError) as caught:
        ensure_valid(workflow, make_registry(), make_catalog())
    assert len(caught.value.issues) == 2
    assert caught.value.node_id == "a"


def test_input_blocks_cannot_be_gated() -> None:
    """A gate edge into an input block is refused: input blocks always run."""
    workflow = changed(gated_workflow(), edges=(edge("x", "cond.signal", "in.when"),))
    assert summary(issues_of(workflow)) == [("workflow_block_rule", "in", "x", "when")]


def test_multiple_input_takes_several_edges_but_other_inputs_do_not() -> None:
    """Stitch's detections input accepts two edges; its single-edge tiles input refuses a second."""
    workflow = fan_in_workflow()
    assert validate_workflow(workflow, fan_in_registry(), make_catalog()) == []
    extra = changed(workflow, edges=(edge("x", "cut.tiles", "join.tiles"),))
    assert summary(validate_workflow(extra, fan_in_registry(), make_catalog())) == [
        ("workflow_input_already_connected", "join", "x", "tiles")
    ]


def test_the_same_source_port_cannot_feed_an_input_twice() -> None:
    """A multi-edge input refuses a repeated (source port, target port) pair, one issue per extra edge."""
    workflow = fan_in_workflow()
    twice = changed(workflow, edges=(edge("x", "d1.detections", "join.detections"),))
    assert summary(validate_workflow(twice, fan_in_registry(), make_catalog())) == [
        ("workflow_duplicate_connection", "join", "x", "detections")
    ]
