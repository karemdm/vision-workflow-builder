"""Tests for vision_workflow_builder.workflow.graph."""

from types import MappingProxyType

import pytest
from pydantic import ValidationError
from tests.fixtures.workflow.blocks import cascade_workflow, edge, node

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import (
    Node,
    Workflow,
    block_ref_to_json,
    cycle_edges,
    parse_block_ref,
    topological_order,
)
from vision_workflow_builder.workflow.spec import BlockRef


def test_node_parses_and_serialises_block_ref() -> None:
    """Blocks are stored as ``type@version`` text and read back as references."""
    item = node("a", "slice@2")
    assert item.block == BlockRef("slice", 2)
    assert item.model_dump(mode="json")["block"] == "slice@2"
    assert parse_block_ref(BlockRef("x", 1)) == BlockRef("x", 1)
    assert block_ref_to_json(BlockRef("x", 3)) == "x@3"
    for bad in ("slice", 3):
        with pytest.raises(ValidationError):
            Node.model_validate({"id": "a", "block": bad})


def test_lookups() -> None:
    """Nodes are found by id and edges by end."""
    workflow = cascade_workflow()
    found = workflow.node("crop")
    assert found is not None and found.block == BlockRef("crop", 1)
    assert workflow.node("nope") is None
    assert [item.id for item in workflow.incoming("crop")] == ["e5", "e6"]
    assert [item.id for item in workflow.outgoing("in")] == ["e1", "e6"]


def test_topological_order_keeps_saved_order_on_ties() -> None:
    """Every edge goes forward and independent nodes keep their saved order."""
    workflow = cascade_workflow()
    order = topological_order(workflow)
    assert order == ("in", "slice", "det", "stitch", "filter", "crop", "cls", "out")
    position = {node_id: index for index, node_id in enumerate(order)}
    for item in workflow.edges:
        assert position[item.source.node] < position[item.target.node]
    reordered = Workflow(nodes=(node("b", "x@1"), node("a", "x@1"), node("c", "x@1")))
    assert topological_order(reordered) == ("b", "a", "c")


def test_cycles_are_found_with_their_edge() -> None:
    """A cycle is reported with the edge that closes it; self-loops count."""
    workflow = Workflow(
        nodes=(node("a", "x@1"), node("b", "x@1"), node("c", "x@1")),
        edges=(edge("ab", "a.o", "b.i"), edge("bc", "b.o", "c.i"), edge("ca", "c.o", "a.i")),
    )
    assert [item.id for item in cycle_edges(workflow)] == ["ca"]
    with pytest.raises(WorkflowError) as caught:
        topological_order(workflow)
    assert caught.value.code is WorkflowErrorCode.CYCLE
    assert caught.value.edge_id == "ca"
    assert caught.value.node_id == "a"
    loop = Workflow(nodes=(node("a", "x@1"),), edges=(edge("aa", "a.o", "a.i"),))
    assert [item.id for item in cycle_edges(loop)] == ["aa"]


def test_edges_to_unknown_nodes_are_ignored_by_algorithms() -> None:
    """Dangling edges do not break ordering (validation reports them)."""
    workflow = Workflow(nodes=(node("a", "x@1"),), edges=(edge("e", "a.o", "ghost.i"),))
    assert topological_order(workflow) == ("a",)
    assert cycle_edges(workflow) == []


def test_node_params_and_ui_are_frozen_deep_copies() -> None:
    """Edits to the source dict or the node cannot change a value that was hashed."""
    source: dict[str, object] = {"sizes": [1, 2], "inner": {"k": [3]}}
    item = Node.model_validate({"id": "a", "block": "slice@1", "params": source, "ui": {"x": 1}})
    source["sizes"].append(9)  # type: ignore[attr-defined]
    assert isinstance(item.params, MappingProxyType) and isinstance(item.ui, MappingProxyType)
    assert item.params["sizes"] == (1, 2)
    with pytest.raises(TypeError):
        item.params["new"] = 1  # type: ignore[index]
    with pytest.raises(TypeError):
        item.params["inner"]["k"] = 1  # type: ignore[index]
    assert item.model_dump(mode="json")["params"] == {"sizes": [1, 2], "inner": {"k": [3]}}
    assert Node.model_validate(item.model_dump(mode="json")) == item
    assert Node(id="b", block=BlockRef("slice", 1)).params == {}
