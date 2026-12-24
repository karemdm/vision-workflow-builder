"""Tests for vision_workflow_builder.workflow.executor."""

import itertools

import pytest
from tests.fixtures.workflow.blocks import (
    Counter,
    ImageInput,
    cascade_workflow,
    edge,
    gated_workflow,
    image_source,
    make_catalog,
    make_registry,
    model_versions,
    node,
)

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.executor import (
    ExecutionResult,
    NodeStatus,
    Outputs,
    execute,
    run_cache_key,
    source_hash,
)
from vision_workflow_builder.workflow.freezing import thaw
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.planning import PlannedNode
from vision_workflow_builder.workflow.ports import (
    BooleanValue,
    DetectionsValue,
    ImageValue,
    PortValueBase,
    ReportValue,
    TilesValue,
)
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.serialization import dump_workflow, load_workflow
from vision_workflow_builder.workflow.spec import BlockContext, BlockRef


def run(workflow: Workflow, sources: dict[str, dict[str, PortValueBase]] | None = None) -> ExecutionResult:
    """Execute with the fake registry and catalog.

    Args:
        workflow: Workflow to run.
        sources: Values of the input blocks (default: a 1000x700 image for ``in``).

    Returns:
        The result.
    """
    return execute(
        workflow,
        make_registry(),
        make_catalog(),
        sources or {"in": image_source()},
        model_versions=model_versions(workflow),
    )


def statuses(result: ExecutionResult) -> dict[str, NodeStatus]:
    """Map node ids to their trace status.

    Args:
        result: Execution result.

    Returns:
        Status per node.
    """
    return {entry.node_id: entry.status for entry in result.trace}


def report_rows(result: ExecutionResult) -> tuple[dict[str, object], ...]:
    """Return the report rows of the ``out`` node.

    Args:
        result: Execution result.

    Returns:
        The rows.
    """
    report = result.output("out", "report")
    assert isinstance(report, ReportValue)
    return tuple(thaw(row) for row in report.rows)


def test_golden_slice_detect_stitch_crop_classify_attach() -> None:
    """Template 4 with slicing: tile detections land on the full image with second-stage labels."""
    result = run(cascade_workflow())
    tiles = result.output("slice", "tiles")
    assert isinstance(tiles, TilesValue) and len(tiles.items) == 4
    assert report_rows(result) == (
        {"region": "det-0", "class": "person", "box": [10.0, 10.0, 50.0, 30.0], "label": "bus"},
        {"region": "det-1", "class": "person", "box": [370.0, 10.0, 410.0, 30.0], "label": "bus"},
        {"region": "det-2", "class": "person", "box": [10.0, 70.0, 50.0, 90.0], "label": "bus"},
        {"region": "det-3", "class": "person", "box": [370.0, 70.0, 410.0, 90.0], "label": "bus"},
    )
    assert set(statuses(result).values()) == {NodeStatus.SOURCE, NodeStatus.RAN}
    assert [entry.node_id for entry in result.trace] == list(result.plan.order)


def test_true_gate_runs_the_branch() -> None:
    """When the class is present the gated detector runs."""
    result = run(gated_workflow("person"))
    assert result.output("cond", "signal") == BooleanValue(value=True)
    assert statuses(result)["det2"] is NodeStatus.RAN
    assert {row["class"] for row in report_rows(result)} == {"car"}


def test_false_gate_skips_with_typed_empty_values() -> None:
    """A false gate gives the typed empty value marked with the gate; Output records the skip."""
    result = run(gated_workflow("vehicle"))
    skipped = result.output("det2", "detections")
    assert skipped == DetectionsValue(skipped_by="cond")
    trace = {entry.node_id: entry for entry in result.trace}
    assert trace["det2"].status is NodeStatus.SKIPPED
    assert trace["det2"].skipped_by == "cond"
    assert statuses(result)["out"] is NodeStatus.RAN
    assert report_rows(result) == ({"skipped_by": "cond"},)


def test_skips_propagate_through_model_blocks_and_gates() -> None:
    """Downstream of a skipped value, propagate-policy blocks skip and a skipped gate skips too."""
    base = gated_workflow("vehicle")
    workflow = Workflow(
        nodes=(
            *base.nodes,
            node("cond2", "condition@1", {"classes": ["car"]}),
            node("det3", "fake_detect@1", class_set=("bus",)),
        ),
        edges=(
            *base.edges,
            edge("e7", "det2.detections", "cond2.detections"),
            edge("e8", "slice.tiles", "det3.tiles"),
            edge("e9", "cond2.signal", "det3.when"),
        ),
    )
    result = run(workflow)
    assert result.output("cond2", "signal") == BooleanValue(skipped_by="cond")
    assert result.output("det3", "detections") == DetectionsValue(skipped_by="cond")


def test_adapter_is_applied_on_the_edge() -> None:
    """Instances reach a detections input without their masks."""
    workflow = Workflow(
        nodes=(
            node("in", "image_input@1"),
            node("seg", "fake_segment@1", class_set=("car",)),
            node("out", "report@1"),
        ),
        edges=(edge("e1", "in.image", "seg.image"), edge("e2", "seg.instances", "out.detections")),
    )
    assert report_rows(run(workflow)) == (
        {"region": "s0", "class": "car", "box": [0.0, 0.0, 2.0, 2.0], "label": None},
    )


def counting_workflow() -> tuple[Workflow, BlockRegistry, Counter]:
    """Build ``in -> counter`` with a counter block that records its runs.

    Returns:
        The workflow, a registry holding the counter and the counter itself.
    """
    counter = Counter()
    registry = BlockRegistry([ImageInput(), counter])
    workflow = Workflow(
        nodes=(node("in", "image_input@1"), node("count", "counter@1")),
        edges=(edge("e1", "in.image", "count.image"),),
    )
    return workflow, registry, counter


def test_cache_reuses_outputs_by_key() -> None:
    """The second run of the same item hits the cache; another item runs again."""
    workflow, registry, counter = counting_workflow()
    cache: dict[str, Outputs] = {}
    first = execute(workflow, registry, make_catalog(), {"in": image_source()}, cache=cache)
    second = execute(workflow, registry, make_catalog(), {"in": image_source()}, cache=cache)
    assert counter.runs == 1
    assert statuses(second)["count"] is NodeStatus.CACHED
    assert second.output("count", "image") == first.output("count", "image")
    execute(workflow, registry, make_catalog(), {"in": image_source(content_hash="item-2")}, cache=cache)
    assert counter.runs == 2
    assert len(cache) == 2


def test_trace_uses_the_clock() -> None:
    """Durations come from the injected clock."""
    workflow, registry, _ = counting_workflow()
    ticks = itertools.count(start=0.0, step=0.5)
    result = execute(workflow, registry, make_catalog(), {"in": image_source()}, clock=lambda: next(ticks))
    assert [entry.seconds for entry in result.trace] == [0.5, 0.5]


def test_source_hash_depends_on_content() -> None:
    """Two different items hash differently; equal items hash equally."""
    assert source_hash(image_source()) == source_hash(image_source())
    assert source_hash(image_source()) != source_hash(image_source(width=999))


def single(block: str) -> Workflow:
    """Build ``in -> <block>``.

    Args:
        block: Pinned block of the second node.

    Returns:
        The workflow.
    """
    return Workflow(
        nodes=(node("in", "image_input@1"), node("n", block)),
        edges=(edge("e1", "in.image", "n.image"),),
    )


def test_block_failure_is_wrapped_with_node_id() -> None:
    """An exception in a block becomes a coded error on its node."""
    with pytest.raises(WorkflowError) as caught:
        run(single("explode@1"))
    assert (caught.value.code, caught.value.node_id) == (WorkflowErrorCode.BLOCK_FAILED, "n")
    assert "RuntimeError: boom" in caught.value.message
    assert isinstance(caught.value.__cause__, RuntimeError)


def test_wrong_output_kind_is_refused() -> None:
    """A block returning another kind than declared fails."""
    with pytest.raises(WorkflowError) as caught:
        run(single("liar@1"))
    assert (caught.value.code, caught.value.node_id) == (WorkflowErrorCode.INVALID_BLOCK_OUTPUT, "n")


@pytest.mark.parametrize(
    "values",
    [{}, {"image": ImageValue(), "extra": ImageValue()}, {"image": BooleanValue()}],
)
def test_source_values_must_match_outputs(values: dict[str, PortValueBase]) -> None:
    """Missing, extra or mistyped source values are refused."""
    with pytest.raises(WorkflowError) as caught:
        run(single("counter@1"), {"in": values})
    assert caught.value.code is WorkflowErrorCode.INVALID_BLOCK_OUTPUT


def test_workflow_error_from_block_passes_through() -> None:
    """A coded error raised by a block keeps its own code."""
    workflow = Workflow(
        nodes=(node("in", "image_input@1"), node("n", "explode@1", {"coded": True})),
        edges=(edge("e1", "in.image", "n.image"),),
    )
    with pytest.raises(WorkflowError) as caught:
        run(workflow)
    assert (caught.value.code, caught.value.node_id) == (WorkflowErrorCode.DEGENERATE_TRANSFORM, "n")


def test_changing_a_result_leaves_the_cache_alone() -> None:
    """The cache keeps its own copy of a node's outputs, so editing a result does not corrupt it."""
    workflow, registry, _ = counting_workflow()
    cache: dict[str, Outputs] = {}
    first = execute(workflow, registry, make_catalog(), {"in": image_source()}, cache=cache)
    kept = first.output("count", "image")
    first.outputs["count"].clear()
    second = execute(workflow, registry, make_catalog(), {"in": image_source()}, cache=cache)
    assert second.output("count", "image") == kept


def test_cache_key_includes_the_gates_that_skipped_the_inputs() -> None:
    """A renamed gate gives a new key, so a cached report never names the old gate."""
    cache: dict[str, Outputs] = {}
    for gate in ("cond", "gate"):
        workflow = load_workflow(dump_workflow(gated_workflow("vehicle")).replace('"cond"', f'"{gate}"'))
        result = execute(
            workflow,
            make_registry(),
            make_catalog(),
            {"in": image_source()},
            model_versions=model_versions(workflow),
            cache=cache,
        )
        assert report_rows(result) == ({"skipped_by": gate},)
        assert statuses(result)["out"] is NodeStatus.RAN
    assert len(cache) == 5  # shared slice, det and cond, plus one report per gate name


def test_run_cache_key_changes_only_with_the_skipping_gate() -> None:
    """Without a skipped input the planned key is kept; each gate id (and port) gives its own key."""
    planned = PlannedNode("n", BlockRef("report", 1), {}, (), None, BlockContext("n"), False, "planned")
    real = BooleanValue(value=True)
    keys = {
        run_cache_key(planned, {"gate": real, "image": real}),
        run_cache_key(planned, {"gate": real, "image": BooleanValue(skipped_by="a")}),
        run_cache_key(planned, {"gate": real, "image": BooleanValue(skipped_by="b")}),
        run_cache_key(planned, {"gate": BooleanValue(skipped_by="a"), "image": real}),
    }
    assert run_cache_key(planned, {"gate": real}) == "planned"
    assert len(keys) == 4 and "planned" in keys
