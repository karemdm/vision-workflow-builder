"""Workflow graph model: nodes pinned to ``type@version``, edges between ports, and graph algorithms."""

import heapq
from collections.abc import Iterator
from types import MappingProxyType
from typing import Annotated

from pydantic import Field, PlainSerializer, PlainValidator, WithJsonSchema

from vision_workflow_builder.workflow.errors import WorkflowError, WorkflowErrorCode
from vision_workflow_builder.workflow.ports import FrozenModel, FrozenObject
from vision_workflow_builder.workflow.spec import BlockRef


def parse_block_ref(value: object) -> BlockRef:
    """Accept a block reference or its ``type@version`` text.

    Args:
        value: Reference or text.

    Returns:
        The reference.

    Raises:
        ValueError: If the value is not a valid reference.
    """
    if isinstance(value, BlockRef):
        return value
    if not isinstance(value, str):
        raise ValueError(f"a block reference is a 'type@version' string, got {type(value).__name__}")
    try:
        return BlockRef.parse(value)
    except WorkflowError as error:
        raise ValueError(error.message) from error


def block_ref_to_json(ref: BlockRef) -> str:
    """Serialise a block reference.

    Args:
        ref: Reference to serialise.

    Returns:
        ``type@version``.
    """
    return str(ref)


BlockRefField = Annotated[
    BlockRef,
    PlainValidator(parse_block_ref),
    PlainSerializer(block_ref_to_json),
    WithJsonSchema({"type": "string", "pattern": r"^[a-z][a-z0-9_]*@[0-9]+$"}),
]
Identifier = Annotated[str, Field(min_length=1, max_length=200)]


class Endpoint(FrozenModel):
    """One end of an edge.

    Attributes:
        node: Node id.
        port: Port name on that node.
    """

    node: Identifier
    port: Identifier


class Edge(FrozenModel):
    """A connection from an output port to an input port.

    Attributes:
        id: Edge id, unique in the workflow.
        source: Output end.
        target: Input end.
    """

    id: Identifier
    source: Endpoint
    target: Endpoint


class Node(FrozenModel):
    """A block placed in the workflow.

    Attributes:
        id: Node id, unique in the workflow.
        block: Pinned block ``type@version``.
        params: Saved parameters (validated against the block's parameter model).
        class_set: Class ids of a model slot's class set, by model class index (``None`` entries are model
            classes that are not used); ``None`` for other blocks.
        ui: Editor-only data (position, collapsed...); never affects results or cache keys.
    """

    id: Identifier
    block: BlockRefField
    params: FrozenObject = Field(default_factory=lambda: MappingProxyType({}))
    class_set: tuple[str | None, ...] | None = None
    ui: FrozenObject = Field(default_factory=lambda: MappingProxyType({}))


class Workflow(FrozenModel):
    """A directed graph of nodes and edges (one workflow version).

    Attributes:
        nodes: Nodes in their saved order (the order breaks ties in topological sorting).
        edges: Edges in their saved order.
    """

    nodes: tuple[Node, ...] = ()
    edges: tuple[Edge, ...] = ()

    def node(self, node_id: str) -> Node | None:
        """Find a node by id.

        Args:
            node_id: Node id.

        Returns:
            The first node with that id, or ``None``.
        """
        return next((node for node in self.nodes if node.id == node_id), None)

    def incoming(self, node_id: str) -> tuple[Edge, ...]:
        """List the edges that end at a node.

        Args:
            node_id: Node id.

        Returns:
            Edges in saved order.
        """
        return tuple(edge for edge in self.edges if edge.target.node == node_id)

    def outgoing(self, node_id: str) -> tuple[Edge, ...]:
        """List the edges that start at a node.

        Args:
            node_id: Node id.

        Returns:
            Edges in saved order.
        """
        return tuple(edge for edge in self.edges if edge.source.node == node_id)


def adjacency(workflow: Workflow) -> dict[str, list[Edge]]:
    """Map each node id to its outgoing edges between known nodes.

    Args:
        workflow: The workflow.

    Returns:
        Outgoing edges per node id, in saved order.
    """
    known = {node.id for node in workflow.nodes}
    edges: dict[str, list[Edge]] = {node_id: [] for node_id in known}
    for edge in workflow.edges:
        if edge.source.node in known and edge.target.node in known:
            edges[edge.source.node].append(edge)
    return edges


def ordered_node_ids(workflow: Workflow) -> list[str]:
    """List distinct node ids in saved order.

    Args:
        workflow: The workflow.

    Returns:
        Node ids, first occurrence only.
    """
    return list(dict.fromkeys(node.id for node in workflow.nodes))


def cycle_edges(workflow: Workflow) -> list[Edge]:
    """Find the edges that close a cycle (back edges of a depth-first search in saved order).

    Removing every returned edge makes the graph acyclic; an empty list means it is a DAG.

    Args:
        workflow: The workflow.

    Returns:
        Back edges, in the order the search meets them.
    """
    outgoing = adjacency(workflow)
    state: dict[str, int] = {}
    back: list[Edge] = []
    for root in ordered_node_ids(workflow):
        if root in state:
            continue
        state[root] = 1
        stack: list[tuple[str, Iterator[Edge]]] = [(root, iter(outgoing[root]))]
        while stack:
            current, edges = stack[-1]
            edge = next(edges, None)
            if edge is None:
                state[current] = 2
                stack.pop()
                continue
            target = edge.target.node
            if state.get(target) == 1:
                back.append(edge)
            elif target not in state:
                state[target] = 1
                stack.append((target, iter(outgoing[target])))
    return back


def topological_order(workflow: Workflow) -> tuple[str, ...]:
    """Order the nodes so every edge goes forward; ties keep the saved order.

    Args:
        workflow: The workflow.

    Returns:
        Node ids in execution order.

    Raises:
        WorkflowError: ``CYCLE`` with the id of an edge that closes a cycle.
    """
    back = cycle_edges(workflow)
    if back:
        edge = back[0]
        raise WorkflowError(
            WorkflowErrorCode.CYCLE,
            f"edge {edge.id} from {edge.source.node} to {edge.target.node} closes a cycle",
            node_id=edge.target.node,
            edge_id=edge.id,
        )
    node_ids = ordered_node_ids(workflow)
    position = {node_id: index for index, node_id in enumerate(node_ids)}
    outgoing = adjacency(workflow)
    pending = dict.fromkeys(node_ids, 0)
    for edges in outgoing.values():
        for edge in edges:
            pending[edge.target.node] += 1
    ready = [(position[node_id], node_id) for node_id, count in pending.items() if count == 0]
    heapq.heapify(ready)
    order: list[str] = []
    while ready:
        _, node_id = heapq.heappop(ready)
        order.append(node_id)
        for edge in outgoing[node_id]:
            pending[edge.target.node] -= 1
            if pending[edge.target.node] == 0:
                heapq.heappush(ready, (position[edge.target.node], edge.target.node))
    return tuple(order)
