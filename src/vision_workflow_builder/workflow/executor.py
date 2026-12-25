"""A small in-process executor: runs a validated workflow for one item, node by node.

It runs pure blocks in the calling thread and is what tests use; the activity runner will reuse it
inside its worker session around real model blocks. Gate semantics (docs/design/02-workflow-engine.md
§5): a false gate, or a skipped gate signal, makes the block output the typed empty value of each of
its outputs, marked with the gate's id. A block whose data input is a skipped value does the same
when its skip policy is ``propagate``; with ``run`` it runs and applies its own merge rule. A skip is
never an error.
"""

import time
from collections.abc import Callable, Mapping, MutableMapping
from dataclasses import dataclass, replace
from enum import StrEnum
from typing import Any

from vision_workflow_builder.workflow.classes import ClassCatalog
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.hashing import hash_json
from vision_workflow_builder.workflow.planning import ExecutionPlan, PlannedNode, plan_from_analysis
from vision_workflow_builder.workflow.ports import (
    BooleanValue,
    PortValueBase,
    adapt,
    empty_value,
    merge_values,
)
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.spec import BlockType, InputOrigin, SkipPolicy
from vision_workflow_builder.workflow.validation import ensure_valid

Outputs = Mapping[str, PortValueBase]


class NodeStatus(StrEnum):
    """How a node's outputs were obtained."""

    SOURCE = "source"
    RAN = "ran"
    CACHED = "cached"
    SKIPPED = "skipped"


@dataclass(frozen=True)
class TraceEntry:
    """What happened to one node.

    Attributes:
        node_id: Node id.
        status: How its outputs were obtained.
        seconds: Time spent, by the executor's clock.
        skipped_by: Gate that skipped the node, for ``skipped``.
    """

    node_id: str
    status: NodeStatus
    seconds: float
    skipped_by: str | None = None


@dataclass(frozen=True)
class ExecutionResult:
    """Outputs and trace of one run.

    Attributes:
        plan: The plan that was run.
        outputs: Output values per node id and port.
        trace: One entry per node, in execution order.
    """

    plan: ExecutionPlan
    outputs: dict[str, dict[str, PortValueBase]]
    trace: tuple[TraceEntry, ...]

    def output(self, node_id: str, port: str) -> PortValueBase:
        """Return one output value.

        Args:
            node_id: Node id.
            port: Output port name.

        Returns:
            The value.

        Raises:
            KeyError: If the node or port has no value.
        """
        return self.outputs[node_id][port]


def source_hash(values: Outputs) -> str:
    """Hash the values supplied for an input block.

    Args:
        values: Output values by port.

    Returns:
        The content hash of the item.
    """
    return hash_json({port: value.content_hash() for port, value in values.items()})


def checked_outputs(node_id: str, block: BlockType[Any], outputs: Outputs) -> dict[str, PortValueBase]:
    """Check that a block produced exactly its declared outputs with the declared kinds.

    Args:
        node_id: Node id, for errors.
        block: Block type.
        outputs: Values produced.

    Returns:
        A copy of the outputs.

    Raises:
        WorkflowError: ``INVALID_BLOCK_OUTPUT`` if ports or kinds differ from the specification.
    """
    declared = {port.name: port.kind for port in block.spec.outputs}
    if set(outputs) != set(declared):
        raise WorkflowError(
            WorkflowErrorCode.INVALID_BLOCK_OUTPUT,
            f"{block.spec.ref} produced ports {sorted(outputs)}, expected {sorted(declared)}",
            node_id=node_id,
        )
    for port, value in outputs.items():
        if not isinstance(value, PortValueBase) or value.kind != declared[port]:
            raise WorkflowError(
                WorkflowErrorCode.INVALID_BLOCK_OUTPUT,
                f"{block.spec.ref} output {port!r} is not a {declared[port]} value",
                node_id=node_id,
            )
    return dict(outputs)


def skip_reason(
    planned: PlannedNode, block: BlockType[Any], values: Mapping[str, PortValueBase]
) -> str | None:
    """Decide whether a node is skipped, and by which gate.

    Args:
        planned: The planned node.
        block: Its block type.
        values: Its gate value (under the gate port) and data input values.

    Returns:
        Id of the gate that skips the node, or ``None`` when it runs.
    """
    if planned.gate is not None:
        signal = values[planned.gate.port]
        if signal.skipped_by is not None:
            return signal.skipped_by
        if isinstance(signal, BooleanValue) and not signal.value:
            return planned.gate.source_node
    if block.spec.skip_policy is SkipPolicy.PROPAGATE:
        for item in planned.inputs:
            skipped_by = values[item.port].skipped_by
            if skipped_by is not None:
                return skipped_by
    return None


def gather_inputs(
    planned: PlannedNode, block: BlockType[Any], outputs: Mapping[str, Mapping[str, PortValueBase]]
) -> dict[str, PortValueBase]:
    """Collect a node's input values (gate included), adapted to each input's kind.

    An input with several edges (a ``multiple`` port) gets one value that joins the items of its
    edges in the planned order (sorted by the cache key of the upstream node).

    Args:
        planned: The planned node.
        block: Its block type.
        outputs: Outputs of the nodes already run.

    Returns:
        Values by input port name.
    """
    found: dict[str, list[PortValueBase]] = {}
    connected = (*planned.inputs, planned.gate) if planned.gate is not None else planned.inputs
    for item in connected:
        port = block.spec.input_port(item.port)
        value = outputs[item.source_node][item.source_port]
        found.setdefault(item.port, []).append(adapt(value, port.kind) if port is not None else value)
    return {name: merge_values(values) for name, values in found.items()}


def input_origins(
    planned: PlannedNode, outputs: Mapping[str, Mapping[str, PortValueBase]]
) -> tuple[InputOrigin, ...]:
    """Say which node produced which slice of each merged data input.

    The edges are in the order ``gather_inputs`` merges them, so the counts split a merged ``items``
    tuple back into the contribution of each upstream node.

    Args:
        planned: The planned node.
        outputs: Outputs of the nodes already run.

    Returns:
        One origin per data edge: input port, source node, its block and its item count.
    """
    return tuple(
        InputOrigin(
            item.port,
            item.source_node,
            item.source_block,
            len(getattr(outputs[item.source_node][item.source_port], "items", ())),
        )
        for item in planned.inputs
    )


def run_block(
    planned: PlannedNode,
    block: BlockType[Any],
    inputs: Mapping[str, PortValueBase],
    origins: tuple[InputOrigin, ...] = (),
) -> dict[str, PortValueBase]:
    """Run one block and check its outputs.

    Args:
        planned: The planned node.
        block: Its block type.
        inputs: Data input values.
        origins: Producer of each slice of the data inputs, given to the block in its context.

    Returns:
        The checked outputs.

    Raises:
        WorkflowError: ``BLOCK_FAILED`` when the block raises, ``INVALID_BLOCK_OUTPUT`` when its
            outputs do not match its specification.
    """
    params = block.parse_params(planned.params)
    try:
        produced = block.run(inputs, params, replace(planned.context, input_origins=origins))
    except WorkflowError:
        raise
    except Exception as error:
        raise WorkflowError(
            WorkflowErrorCode.BLOCK_FAILED,
            f"{planned.block} failed: {type(error).__name__}: {error}",
            node_id=planned.node_id,
        ) from error
    return checked_outputs(planned.node_id, block, produced)


def run_cache_key(planned: PlannedNode, values: Mapping[str, PortValueBase]) -> str:
    """Return the key under which a node's outputs are cached in this run.

    The planned key is built from the workflow structure alone. Which gate skipped an input is known
    only at run time, and a ``run``-policy block may record it in its outputs, so the gates (the
    ``skipped_by`` of every input, the gate signal included) are folded into the key. Without any
    skipped input the planned key is returned unchanged.

    Args:
        planned: The planned node.
        values: Its gate value (under the gate port) and data input values.

    Returns:
        The planned key, or a hash of it with the ``skipped_by`` of the inputs.
    """
    skipped = {
        port: value.skipped_by for port, value in sorted(values.items()) if value.skipped_by is not None
    }
    if not skipped:
        return planned.cache_key
    return hash_json({"key": planned.cache_key, "skipped_by": skipped})


def execute_node(
    planned: PlannedNode,
    block: BlockType[Any],
    outputs: Mapping[str, Mapping[str, PortValueBase]],
    cache: MutableMapping[str, Outputs] | None,
) -> tuple[dict[str, PortValueBase], NodeStatus, str | None]:
    """Produce the outputs of one non-source node.

    Args:
        planned: The planned node.
        block: Its block type.
        outputs: Outputs of the nodes already run.
        cache: Outputs by cache key, read and written when given.

    Returns:
        The outputs, how they were obtained and the gate that skipped the node (if any).
    """
    values = gather_inputs(planned, block, outputs)
    key = run_cache_key(planned, values)
    if cache is not None and key in cache:
        return dict(cache[key]), NodeStatus.CACHED, None
    skipped_by = skip_reason(planned, block, values)
    if skipped_by is not None:
        empties = {port.name: empty_value(port.kind, skipped_by) for port in block.spec.outputs}
        return empties, NodeStatus.SKIPPED, skipped_by
    data_inputs = {item.port: values[item.port] for item in planned.inputs}
    produced = run_block(planned, block, data_inputs, input_origins(planned, outputs))
    if cache is not None:
        cache[key] = dict(produced)
    return produced, NodeStatus.RAN, None


def execute(
    workflow: Workflow,
    registry: BlockRegistry,
    catalog: ClassCatalog,
    sources: Mapping[str, Outputs],
    *,
    model_versions: Mapping[str, str] | None = None,
    cache: MutableMapping[str, Outputs] | None = None,
    clock: Callable[[], float] = time.perf_counter,
) -> ExecutionResult:
    """Validate, plan and run a workflow for one item.

    Args:
        workflow: The workflow.
        registry: Known block types.
        catalog: Project class catalog.
        sources: Output values of each input block, by node id then port (the item).
        model_versions: Model version per model-slot node id; every model slot needs one (enters cache keys).
        cache: Outputs by cache key; hits are reused, runs are stored. Skipped nodes are not cached.
        clock: Monotonic clock in seconds, for the trace.

    Returns:
        Outputs and trace.

    Raises:
        WorkflowValidationError: If the workflow is invalid.
        WorkflowError: If sources do not match the input blocks or a block fails.
    """
    analysis = ensure_valid(workflow, registry, catalog)
    source_outputs = {
        node_id: checked_outputs(node_id, analysis.blocks[node_id], values)
        for node_id, values in sources.items()
        if node_id in analysis.blocks
    }
    hashes = {node_id: source_hash(values) for node_id, values in sources.items()}
    plan = plan_from_analysis(workflow, analysis, hashes, model_versions)
    outputs: dict[str, dict[str, PortValueBase]] = {}
    trace: list[TraceEntry] = []
    for planned in plan.nodes:
        started = clock()
        if planned.is_source:
            outputs[planned.node_id] = source_outputs[planned.node_id]
            status, skipped_by = NodeStatus.SOURCE, None
        else:
            block = analysis.blocks[planned.node_id]
            outputs[planned.node_id], status, skipped_by = execute_node(planned, block, outputs, cache)
        trace.append(TraceEntry(planned.node_id, status, clock() - started, skipped_by))
    return ExecutionResult(plan, outputs, tuple(trace))
