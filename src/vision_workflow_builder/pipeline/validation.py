"""Pipeline document validation: every graph problem of a canvas, with node, edge and port ids.

Checks (docs/design/10-project-pipeline.md §3.18, docs/design/13-slice1-contracts.md §7.2): unique
node and edge ids, known blocks, links between existing nodes and declared ports, equal port kinds
(``port_kind_mismatch``), one link per input except ``items`` inputs, which accept several but never
the same output twice (``port_single_link``), and no loop (``pipeline_cycle``, reported on every link
that lies on a loop). Validation collects every issue instead of stopping at the first, so the
canvas can show them all. Block parameters and run-time rules belong to each block.
"""

from collections.abc import Mapping
from dataclasses import dataclass, field

from vision_workflow_builder.pipeline.document import PipelineDocument, PipelineEdge, PipelineNode
from vision_workflow_builder.pipeline.issues import PipelineIssue, PipelineIssueCode
from vision_workflow_builder.pipeline.ports import BlockPorts, kinds_connect

Code = PipelineIssueCode
PortCatalog = Mapping[str, BlockPorts]
"""Ports of every known block, by pinned reference ``type@version``."""


@dataclass
class PipelineAnalysis:
    """What validation learned about a document.

    Attributes:
        issues: Every problem found, in a stable order.
        nodes: Nodes by id (first occurrence of a repeated id).
        ports: Ports of each node whose block is known, by node id.
        edges: Links that passed the link checks, in saved order.
    """

    issues: list[PipelineIssue] = field(default_factory=list)
    nodes: dict[str, PipelineNode] = field(default_factory=dict)
    ports: dict[str, BlockPorts] = field(default_factory=dict)
    edges: list[PipelineEdge] = field(default_factory=list)

    @property
    def is_valid(self) -> bool:
        """Tell whether no issue was found.

        Returns:
            ``True`` for a valid document.
        """
        return not self.issues


def check_nodes(document: PipelineDocument, catalog: PortCatalog, analysis: PipelineAnalysis) -> None:
    """Check node ids and block references.

    Args:
        document: The document.
        catalog: Ports of the known blocks.
        analysis: Collects issues, nodes and their ports.
    """
    for node in document.nodes:
        if node.id in analysis.nodes:
            message = f"node id {node.id} is used twice"
            analysis.issues.append(PipelineIssue(Code.DUPLICATE_NODE_ID, message, node_id=node.id))
            continue
        analysis.nodes[node.id] = node
        ports = catalog.get(node.block)
        if ports is None:
            message = f"block {node.block} is not known"
            analysis.issues.append(PipelineIssue(Code.UNKNOWN_BLOCK, message, node_id=node.id))
        else:
            analysis.ports[node.id] = ports


def unknown_port_issue(edge: PipelineEdge, side: str, analysis: PipelineAnalysis) -> PipelineIssue:
    """Describe a link end that names a port its block does not declare.

    Args:
        edge: The link.
        side: ``"output"`` for the source end, ``"input"`` for the target end.
        analysis: Nodes resolved so far.

    Returns:
        The ``UNKNOWN_PORT`` issue, located on that end's node and port.
    """
    end = edge.source if side == "output" else edge.target
    message = f"{analysis.nodes[end.node].block} has no {side} {end.port!r}"
    return PipelineIssue(Code.UNKNOWN_PORT, message, node_id=end.node, edge_id=edge.id, port=end.port)


def link_issue(edge: PipelineEdge, analysis: PipelineAnalysis) -> PipelineIssue | None:
    """Check one link's ends, ports and kinds.

    Args:
        edge: The link.
        analysis: Nodes and ports resolved so far.

    Returns:
        The first problem of the link, or ``None`` when it is fine. A link touching a node whose
        block is unknown is not checked further (the node already has an issue).
    """
    for end in (edge.source, edge.target):
        if end.node not in analysis.nodes:
            message = f"edge {edge.id} refers to missing node {end.node}"
            return PipelineIssue(Code.UNKNOWN_NODE, message, edge_id=edge.id)
    source_ports = analysis.ports.get(edge.source.node)
    target_ports = analysis.ports.get(edge.target.node)
    if source_ports is None or target_ports is None:
        return None
    output = source_ports.output(edge.source.port)
    if output is None:
        return unknown_port_issue(edge, "output", analysis)
    target = target_ports.input(edge.target.port)
    if target is None:
        return unknown_port_issue(edge, "input", analysis)
    if not kinds_connect(output.kind, target.kind):
        message = f"cannot link a {output.kind} output to a {target.kind} input"
        return PipelineIssue(
            Code.PORT_KIND_MISMATCH, message, node_id=edge.target.node, edge_id=edge.id, port=edge.target.port
        )
    return None


def single_link_issue(edge: PipelineEdge, analysis: PipelineAnalysis) -> PipelineIssue | None:
    """Check that a link does not give an input a second link it cannot take.

    Args:
        edge: A link whose ends and kinds are fine.
        analysis: Links accepted so far.

    Returns:
        ``PORT_SINGLE_LINK`` for a second link into a one-link input, ``DUPLICATE_LINK`` for the
        same output linked twice to one input, or ``None``.
    """
    port = analysis.ports[edge.target.node].input(edge.target.port)
    feeding = [other for other in analysis.edges if other.target == edge.target]
    located = {"node_id": edge.target.node, "edge_id": edge.id, "port": edge.target.port}
    if any(other.source == edge.source for other in feeding):
        source, target = edge.source, edge.target
        message = f"{source.node}.{source.port} is already linked to {target.node}.{target.port}"
        return PipelineIssue(Code.DUPLICATE_LINK, message, **located)
    if feeding and not (port is not None and port.many):
        message = f"input {edge.target.port!r} of {edge.target.node} takes one link"
        return PipelineIssue(Code.PORT_SINGLE_LINK, message, **located)
    return None


def check_edges(document: PipelineDocument, analysis: PipelineAnalysis) -> None:
    """Check edge ids, link ends, kinds and how many links each input takes.

    Args:
        document: The document.
        analysis: Nodes and ports; collects issues and the links that passed.
    """
    seen_ids: set[str] = set()
    for edge in document.edges:
        if edge.id in seen_ids:
            message = f"edge id {edge.id} is used twice"
            analysis.issues.append(PipelineIssue(Code.DUPLICATE_EDGE_ID, message, edge_id=edge.id))
            continue
        seen_ids.add(edge.id)
        issue = link_issue(edge, analysis)
        if issue is None and edge.source.node in analysis.ports and edge.target.node in analysis.ports:
            issue = single_link_issue(edge, analysis)
            if issue is None:
                analysis.edges.append(edge)
        if issue is not None:
            analysis.issues.append(issue)


def reachable_from(start: str, downstream: Mapping[str, list[str]]) -> set[str]:
    """Collect the nodes reachable from one node by following links forward.

    Args:
        start: Node id to start from (included only if a loop leads back to it).
        downstream: Node ids each node links to.

    Returns:
        The ids reached.
    """
    reached: set[str] = set()
    pending = list(downstream.get(start, []))
    while pending:
        current = pending.pop()
        if current not in reached:
            reached.add(current)
            pending.extend(downstream.get(current, []))
    return reached


def check_cycles(analysis: PipelineAnalysis) -> None:
    """Report every accepted link that lies on a loop.

    A link from ``a`` to ``b`` lies on a loop when ``a`` can be reached again from ``b``. Canvases
    hold tens of blocks, so one walk per node is cheap.

    Args:
        analysis: Accepted links; collects issues.
    """
    downstream: dict[str, list[str]] = {}
    for edge in analysis.edges:
        downstream.setdefault(edge.source.node, []).append(edge.target.node)
    reach = {node_id: reachable_from(node_id, downstream) for node_id in downstream}
    analysis.issues.extend(
        PipelineIssue(
            Code.CYCLE,
            f"edge {edge.id} from {edge.source.node} to {edge.target.node} is part of a loop",
            node_id=edge.target.node,
            edge_id=edge.id,
        )
        for edge in analysis.edges
        if edge.source.node in reach.get(edge.target.node, set())
    )


def analyze_pipeline(document: PipelineDocument, catalog: PortCatalog) -> PipelineAnalysis:
    """Validate a document and keep what was learned on the way.

    Args:
        document: The document.
        catalog: Ports of the known blocks, by ``type@version``.

    Returns:
        The analysis; ``issues`` is empty for a valid document.
    """
    analysis = PipelineAnalysis()
    check_nodes(document, catalog, analysis)
    check_edges(document, analysis)
    check_cycles(analysis)
    return analysis


def validate_pipeline(document: PipelineDocument, catalog: PortCatalog) -> list[PipelineIssue]:
    """List every problem of a document.

    Args:
        document: The document.
        catalog: Ports of the known blocks, by ``type@version``.

    Returns:
        The issues; empty for a valid document.
    """
    return analyze_pipeline(document, catalog).issues
