"""Tests for vision_workflow_builder.workflow.blocks.input."""

import pytest
from tests.fixtures.workflow.blocks import (
    fan_in_registry,
    image_source,
    input_chain_workflow,
    make_catalog,
    model_versions,
    node,
)

from vision_workflow_builder.workflow.block_metadata import metadata_for
from vision_workflow_builder.workflow.blocks import Input, builtin_registry
from vision_workflow_builder.workflow.blocks.input import InputParams
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.executor import NodeStatus, Outputs, execute
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.planning import plan_workflow
from vision_workflow_builder.workflow.ports import DetectionsValue, PortKind
from vision_workflow_builder.workflow.spec import BlockCategory, BlockContext, BlockRef
from vision_workflow_builder.workflow.validation import validate_workflow


def test_contract_metadata_and_registration() -> None:
    """Input is a source with one image output and no inputs, limited to one per workflow, and registered."""
    spec = Input.spec
    assert spec.ref == BlockRef("input", 1) and spec.category is BlockCategory.INPUT and spec.is_source
    assert spec.inputs == () and [(port.name, port.kind) for port in spec.outputs] == [
        ("image", PortKind.IMAGE)
    ]
    assert spec.max_per_workflow == 1
    assert builtin_registry().get(spec.ref).spec is spec
    assert metadata_for(spec).icon == "image"
    with pytest.raises(Exception, match="extra"):
        Input().parse_params({"x": 1})
    assert Input().parse_params({}) == InputParams()


def test_input_is_never_run() -> None:
    """The values of an input block come from the item, so running it is an error."""
    with pytest.raises(WorkflowError) as caught:
        Input().run({}, InputParams(), BlockContext("in", frozenset(), frozenset()))
    assert caught.value.code is WorkflowErrorCode.BLOCK_FAILED and caught.value.node_id == "in"


def test_a_second_input_is_refused_on_the_extra_node() -> None:
    """Two Input blocks give one ``workflow_block_limit_exceeded`` issue, on the second node."""
    base = input_chain_workflow()
    workflow = Workflow(nodes=(*base.nodes, node("in2", "input@1")), edges=base.edges)
    issues = validate_workflow(workflow, fan_in_registry(), make_catalog())
    assert [(issue.code, issue.node_id) for issue in issues] == [
        (WorkflowErrorCode.BLOCK_LIMIT_EXCEEDED, "in2")
    ]
    assert "at most 1 input@1" in issues[0].message


def test_graphs_without_an_input_keep_their_behaviour() -> None:
    """With no Input block the downstream blocks only report their missing required input (no new rule)."""
    workflow = Workflow(nodes=(node("cut", "slice@1"),), edges=())
    issues = validate_workflow(workflow, builtin_registry(), make_catalog())
    assert [issue.code for issue in issues] == [WorkflowErrorCode.REQUIRED_INPUT_MISSING]
    assert validate_workflow(Workflow(nodes=(), edges=()), builtin_registry(), make_catalog()) == []


def test_cache_key_follows_the_item_hash() -> None:
    """Every key downstream of Input changes with the item hash and with nothing else."""
    workflow = input_chain_workflow()
    versions = model_versions(workflow)
    plans = [
        plan_workflow(workflow, fan_in_registry(), make_catalog(), {"in": item}, versions)
        for item in ("frame-1", "frame-1", "frame-2")
    ]
    assert plans[0].cache_keys == plans[1].cache_keys
    assert all(plans[0].cache_keys[name] != plans[2].cache_keys[name] for name in plans[0].order)


def test_chain_runs_and_reuses_the_cache_per_item() -> None:
    """Input -> Slice -> Stitch -> NMS runs on an item; a repeat is cached, another item runs again."""
    workflow, registry, cache = input_chain_workflow(), fan_in_registry(), dict[str, Outputs]()
    versions = model_versions(workflow)

    def run(item: str) -> dict[str, NodeStatus]:
        result = execute(
            workflow, registry, make_catalog(), {"in": image_source(content_hash=item)},
            model_versions=versions, cache=cache,
        )  # fmt: skip
        found = result.output("nms", "detections")
        assert isinstance(found, DetectionsValue) and found.items
        return {entry.node_id: entry.status for entry in result.trace}

    first, repeat, other = run("a"), run("a"), run("b")
    assert first["in"] is NodeStatus.SOURCE and first["nms"] is NodeStatus.RAN
    assert repeat["in"] is NodeStatus.SOURCE and {repeat[name] for name in ("cut", "det", "join", "nms")} == {
        NodeStatus.CACHED
    }
    assert other["nms"] is NodeStatus.RAN
