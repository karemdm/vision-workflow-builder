"""Tests for vision_workflow_builder.workflow.planning."""

import pytest
from tests.fixtures.workflow.blocks import (
    cascade_workflow,
    fan_in_registry,
    fan_in_workflow,
    gated_workflow,
    make_catalog,
    make_registry,
    model_versions,
)

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode, WorkflowValidationError
from vision_workflow_builder.workflow.graph import Node, Workflow
from vision_workflow_builder.workflow.planning import (
    CACHE_KEY_VERSION,
    ExecutionPlan,
    NodeInput,
    compute_cache_key,
    plan_workflow,
)
from vision_workflow_builder.workflow.spec import BlockRef

SOURCES = {"in": "item-hash-1"}


def plan(
    workflow: Workflow, sources: dict[str, str] | None = None, models: dict[str, str] | None = None
) -> ExecutionPlan:
    """Plan with the fake registry and catalog.

    Args:
        workflow: Workflow to plan.
        sources: Content hash per input node.
        models: Model version per slot node, over version ``model-v1`` for every slot.

    Returns:
        The plan.
    """
    return plan_workflow(
        workflow,
        make_registry(),
        make_catalog(),
        SOURCES if sources is None else sources,
        {**model_versions(workflow), **(models or {})},
    )


def with_node(workflow: Workflow, node_id: str, **update: object) -> Workflow:
    """Replace fields of one node.

    Args:
        workflow: Base workflow.
        node_id: Node to change.
        **update: Fields to replace.

    Returns:
        The new workflow.
    """
    nodes = tuple(item.model_copy(update=update) if item.id == node_id else item for item in workflow.nodes)
    return Workflow(nodes=nodes, edges=workflow.edges)


def changed_keys(before: ExecutionPlan, after: ExecutionPlan) -> set[str]:
    """List nodes whose cache key differs.

    Args:
        before: First plan.
        after: Second plan.

    Returns:
        Node ids with a different key.
    """
    return {node_id for node_id, key in before.cache_keys.items() if after.cache_keys[node_id] != key}


def test_plan_orders_nodes_and_collects_inputs() -> None:
    """Nodes come in topological order with sorted inputs and filled-in parameters."""
    result = plan(cascade_workflow())
    assert result.order == ("in", "slice", "det", "stitch", "filter", "crop", "cls", "out")
    crop = result.node("crop")
    assert crop.inputs == (
        NodeInput("detections", "filter", "detections", "e5", "class_filter@1"),
        NodeInput("image", "in", "image", "e6", "image_input@1"),
    )
    assert crop.gate is None
    assert result.node("in").is_source
    assert result.node("slice").params == {"tile_size": 640, "overlap": 0.2}
    assert result.node("cls").context.class_set == frozenset({"car", "truck", "bus"})
    with pytest.raises(KeyError):
        result.node("nope")


def test_gate_input_is_separate() -> None:
    """The ``when`` edge becomes the gate and not a data input."""
    det2 = plan(gated_workflow()).node("det2")
    assert det2.gate == NodeInput("when", "cond", "signal", "e5", "condition@1")
    assert [item.port for item in det2.inputs] == ["tiles"]


def test_keys_are_deterministic_and_hex() -> None:
    """Planning twice gives the same 64-hex keys, all distinct."""
    first, second = plan(cascade_workflow()), plan(cascade_workflow())
    assert first.cache_keys == second.cache_keys
    keys = list(first.cache_keys.values())
    assert len(set(keys)) == len(keys)
    assert all(len(key) == 64 and int(key, 16) >= 0 for key in keys)


def test_upstream_param_change_invalidates_only_downstream() -> None:
    """Changing the filter invalidates filter, crop, classify and the report; nothing upstream."""
    before = plan(cascade_workflow())
    after = plan(with_node(cascade_workflow(), "filter", params={"classes": ["person", "vehicle"]}))
    assert changed_keys(before, after) == {"filter", "crop", "cls", "out"}


def test_item_change_invalidates_everything() -> None:
    """A different item changes every key."""
    before = plan(cascade_workflow())
    after = plan(cascade_workflow(), sources={"in": "item-hash-2"})
    assert changed_keys(before, after) == set(before.order)


def test_model_version_and_class_set_enter_the_key() -> None:
    """A new model version or class set of a slot invalidates that slot and what follows."""
    before = plan(cascade_workflow())
    retrained = plan(cascade_workflow(), models={"cls": "model-v2"})
    assert changed_keys(before, retrained) == {"cls", "out"}
    renamed = plan(with_node(cascade_workflow(), "cls", class_set=("car", "truck")))
    assert changed_keys(before, renamed) == {"cls", "out"}
    skipped = plan(with_node(cascade_workflow(), "cls", class_set=("car", None)))
    assert changed_keys(before, skipped) == {"cls", "out"}


def test_defaults_and_ui_do_not_change_keys() -> None:
    """Omitting a default or moving a node in the editor keeps every key."""
    before = plan(cascade_workflow())
    spelled = with_node(cascade_workflow(), "crop", params={}, ui={"x": 10, "y": 20})
    assert changed_keys(before, plan(spelled)) == set()
    defaults = with_node(cascade_workflow(), "slice", params={})
    assert changed_keys(before, plan(defaults)) == set()


def test_block_version_enters_the_key() -> None:
    """The pinned version is part of the key recipe."""
    params = {"a": 1}
    one = compute_cache_key(BlockRef("x", 1), params, [])
    two = compute_cache_key(BlockRef("x", 2), params, [])
    assert one != two
    assert compute_cache_key(
        BlockRef("x", 1), params, [("b", "k2", "o"), ("a", "k1", "o")]
    ) == compute_cache_key(BlockRef("x", 1), params, [("a", "k1", "o"), ("b", "k2", "o")])
    assert CACHE_KEY_VERSION == 1


def test_source_hashes_must_match_input_blocks() -> None:
    """Every input block needs a hash and only input blocks may have one."""
    with pytest.raises(WorkflowError) as missing:
        plan(cascade_workflow(), sources={})
    assert (missing.value.code, missing.value.node_id) == (WorkflowErrorCode.MISSING_SOURCE_VALUE, "in")
    with pytest.raises(WorkflowError) as extra:
        plan(cascade_workflow(), sources={"in": "h", "crop": "h"})
    assert (extra.value.code, extra.value.node_id) == (WorkflowErrorCode.UNKNOWN_NODE, "crop")


def test_invalid_workflow_is_not_planned() -> None:
    """Planning validates first."""
    workflow = Workflow(nodes=(Node.model_validate({"id": "a", "block": "ghost@1"}),))
    with pytest.raises(WorkflowValidationError):
        plan(workflow)


def test_class_order_enters_the_key() -> None:
    """Class indices follow the saved order, so reordering a class set changes the slot's key."""
    before = plan(cascade_workflow())
    reordered = plan(with_node(cascade_workflow(), "cls", class_set=("truck", "car", "bus")))
    assert changed_keys(before, reordered) == {"cls", "out"}


def test_model_slot_needs_a_model_version() -> None:
    """Planning refuses a model slot without a model version."""
    with pytest.raises(WorkflowError) as caught:
        plan_workflow(cascade_workflow(), make_registry(), make_catalog(), SOURCES, {"det": "model-v1"})
    assert caught.value.code is WorkflowErrorCode.MISSING_MODEL_VERSION
    assert caught.value.node_id == "cls"


def test_edges_into_a_multiple_input_are_ordered_by_upstream_key() -> None:
    """The saved edge order does not change the planned input order nor the cache key."""
    versions = {"d1": "m", "d2": "m"}
    plans = [
        plan_workflow(fan_in_workflow(swap), fan_in_registry(), make_catalog(), SOURCES, versions)
        for swap in (False, True)
    ]
    joined = [[(i.port, i.source_node) for i in p.node("join").inputs] for p in plans]
    assert joined[0] == joined[1]
    assert plans[0].cache_keys == plans[1].cache_keys
    assert [port for port, _ in joined[0]].count("detections") == 2
