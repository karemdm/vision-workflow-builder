"""Execution planning without running models: order, inputs, gates and Merkle cache keys.

The cache key of a node is ``hash(block type@version, params, upstream keys, content hash, model
version, class set)`` (docs/design/02-workflow-engine.md §5; the class set of a model slot is added
because it changes what the slot outputs). Parameters enter the key after validation, with
defaults filled in, so a saved workflow that omits a default and one that spells it out share keys.
The content hash is the hash of the item for input blocks and ``None`` otherwise, so an upstream
change invalidates everything downstream, and only that. Editor data (``Node.ui``) never enters a key.
"""

from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from pydantic import JsonValue

from vision_workflow_builder.workflow.classes import ClassCatalog
from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.graph import Workflow
from vision_workflow_builder.workflow.hashing import hash_json
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.spec import GATE_PORT, BlockContext, BlockRef
from vision_workflow_builder.workflow.validation import WorkflowAnalysis, ensure_valid

CACHE_KEY_VERSION = 1
"""Bumped when the cache key recipe changes, so old cached outputs are never reused."""


@dataclass(frozen=True)
class NodeInput:
    """One connected input of a planned node.

    Attributes:
        port: Input port name (``when`` for the gate).
        source_node: Node that produces the value.
        source_port: Output port on that node.
        edge_id: Edge that carries the value.
        source_block: Pinned block of the source node, as ``name@version`` (empty when unknown).
    """

    port: str
    source_node: str
    source_port: str
    edge_id: str
    source_block: str = ""


@dataclass(frozen=True)
class PlannedNode:
    """A node ready to run.

    Attributes:
        node_id: Node id.
        block: Pinned block.
        params: Validated parameters as JSON, defaults filled.
        inputs: Connected data inputs, sorted by port name.
        gate: The connected gate input, if any.
        context: Node id and the classes around it.
        is_source: Whether the caller supplies the outputs (input block).
        cache_key: Merkle key of the node's outputs.
    """

    node_id: str
    block: BlockRef
    params: dict[str, JsonValue]
    inputs: tuple[NodeInput, ...]
    gate: NodeInput | None
    context: BlockContext
    is_source: bool
    cache_key: str


@dataclass(frozen=True)
class ExecutionPlan:
    """Nodes in execution order with their cache keys.

    Attributes:
        nodes: Planned nodes in topological order.
    """

    nodes: tuple[PlannedNode, ...]

    @property
    def order(self) -> tuple[str, ...]:
        """Return the node ids in execution order.

        Returns:
            Node ids.
        """
        return tuple(node.node_id for node in self.nodes)

    @property
    def cache_keys(self) -> dict[str, str]:
        """Return the cache key of every node.

        Returns:
            Keys by node id.
        """
        return {node.node_id: node.cache_key for node in self.nodes}

    def node(self, node_id: str) -> PlannedNode:
        """Find a planned node.

        Args:
            node_id: Node id.

        Returns:
            The planned node.

        Raises:
            KeyError: If the node is not in the plan.
        """
        for node in self.nodes:
            if node.node_id == node_id:
                return node
        raise KeyError(node_id)


def compute_cache_key(
    block: BlockRef,
    params: Mapping[str, JsonValue],
    inputs: Sequence[tuple[str, str, str]],
    content_hash: str | None = None,
    model_version: str | None = None,
    class_set: Iterable[str | None] = (),
) -> str:
    """Compute a Merkle cache key.

    Args:
        block: Pinned block.
        params: Validated parameters as JSON.
        inputs: ``(input port, upstream cache key, upstream output port)`` per connected input.
        content_hash: Content hash of the item, for input blocks.
        model_version: Version of the model a model slot runs, if any.
        class_set: Class ids of a model slot's class set, in index order, ``None`` for a model class
            that is not used (the order and the skipped entries are part of the key).

    Returns:
        The SHA-256 key.
    """
    return hash_json(
        {
            "v": CACHE_KEY_VERSION,
            "block": str(block),
            "params": dict(params),
            "inputs": sorted([list(item) for item in inputs]),
            "content": content_hash,
            "model": model_version,
            "classes": list(class_set),
        }
    )


def check_source_hashes(analysis: WorkflowAnalysis, source_hashes: Mapping[str, str]) -> None:
    """Check that source hashes are given for exactly the input blocks.

    Args:
        analysis: Analysis of the valid workflow.
        source_hashes: Content hash per input node id.

    Raises:
        WorkflowError: ``MISSING_SOURCE_VALUE`` for an input block without a hash, ``UNKNOWN_NODE``
            for a hash given to a node that is not an input block.
    """
    sources = {node_id for node_id, block in analysis.blocks.items() if block.spec.is_source}
    for node_id in analysis.order:
        if node_id in sources and node_id not in source_hashes:
            raise WorkflowError(
                WorkflowErrorCode.MISSING_SOURCE_VALUE, f"no item given for input {node_id}", node_id=node_id
            )
    extra = sorted(set(source_hashes) - sources)
    if extra:
        raise WorkflowError(
            WorkflowErrorCode.UNKNOWN_NODE,
            f"{extra[0]} is not an input block of the workflow",
            node_id=extra[0],
        )


def plan_from_analysis(
    workflow: Workflow,
    analysis: WorkflowAnalysis,
    source_hashes: Mapping[str, str],
    model_versions: Mapping[str, str] | None = None,
) -> ExecutionPlan:
    """Plan an already validated workflow.

    Args:
        workflow: The workflow.
        analysis: Its successful analysis.
        source_hashes: Content hash of the item per input node id.
        model_versions: Model version per model-slot node id; every model slot needs one.

    Returns:
        The plan.

    Raises:
        WorkflowError: If source hashes do not match the input blocks, or ``MISSING_MODEL_VERSION``
            when a model slot has no model version (its cache key would ignore model updates).
    """
    check_source_hashes(analysis, source_hashes)
    versions = model_versions or {}
    nodes = {node.id: node for node in workflow.nodes}
    keys: dict[str, str] = {}
    planned: list[PlannedNode] = []
    for node_id in analysis.order:
        node, block = nodes[node_id], analysis.blocks[node_id]
        connected = sorted(
            (
                NodeInput(
                    edge.target.port,
                    edge.source.node,
                    edge.source.port,
                    edge.id,
                    str(nodes[edge.source.node].block),
                )
                for edge in analysis.edges
                if edge.target.node == node_id
            ),
            key=lambda item: (item.port, keys[item.source_node], item.source_port),
        )
        params = analysis.params[node_id].model_dump(mode="json")
        if block.spec.class_slot and node_id not in versions:
            raise WorkflowError(
                WorkflowErrorCode.MISSING_MODEL_VERSION,
                f"no model version given for model slot {node_id}",
                node_id=node_id,
            )
        keys[node_id] = compute_cache_key(
            node.block,
            params,
            [(item.port, keys[item.source_node], item.source_port) for item in connected],
            source_hashes.get(node_id),
            versions.get(node_id),
            node.class_set or (),
        )
        planned.append(
            PlannedNode(
                node_id=node_id,
                block=node.block,
                params=params,
                inputs=tuple(item for item in connected if item.port != GATE_PORT),
                gate=next((item for item in connected if item.port == GATE_PORT), None),
                context=analysis.context(node),
                is_source=block.spec.is_source,
                cache_key=keys[node_id],
            )
        )
    return ExecutionPlan(tuple(planned))


def plan_workflow(
    workflow: Workflow,
    registry: BlockRegistry,
    catalog: ClassCatalog,
    source_hashes: Mapping[str, str],
    model_versions: Mapping[str, str] | None = None,
) -> ExecutionPlan:
    """Validate and plan a workflow.

    Args:
        workflow: The workflow.
        registry: Known block types.
        catalog: Project class catalog.
        source_hashes: Content hash of the item per input node id.
        model_versions: Model version per model-slot node id; every model slot needs one.

    Returns:
        The plan.

    Raises:
        WorkflowValidationError: If the workflow is invalid.
        WorkflowError: If source hashes do not match the input blocks.
    """
    analysis = ensure_valid(workflow, registry, catalog)
    return plan_from_analysis(workflow, analysis, source_hashes, model_versions)
