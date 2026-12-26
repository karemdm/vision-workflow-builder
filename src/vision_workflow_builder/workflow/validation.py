"""Workflow validation (docs/design/02-workflow-engine.md §5, §7): every problem, with node and edge ids.

Checks: unique ids, known blocks, valid parameters, known ports, port kind compatibility (or an
adapter), one edge per input (a ``multiple`` input takes several, never twice from the same source
port), required inputs, acyclicity, class sets against the project catalog, classes referenced by
parameters reaching the node, per-workflow block limits (at most one Input block) and each block's own
rules. Validation collects every issue instead of
stopping at the first, so the editor can show them all at once.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field, replace
from typing import Any

from pydantic import BaseModel, ValidationError

from vision_workflow_builder.workflow.classes import ClassCatalog
from vision_workflow_builder.workflow.errors import (
    ValidationIssue,
    WorkflowErrorCode,
    WorkflowValidationError,
)
from vision_workflow_builder.workflow.graph import Edge, Node, Workflow, cycle_edges, topological_order
from vision_workflow_builder.workflow.model_checks import SlotModel, model_issues
from vision_workflow_builder.workflow.ports import CLASS_KINDS, can_connect
from vision_workflow_builder.workflow.registry import BlockRegistry
from vision_workflow_builder.workflow.spec import GATE_PORT, BlockContext, BlockRef, BlockType

Code = WorkflowErrorCode


@dataclass
class WorkflowAnalysis:
    """What validation learned about a workflow.

    Attributes:
        issues: Every problem found, in a stable order.
        blocks: Block type of each node whose block is registered.
        params: Validated parameters of each node whose parameters are valid.
        edges: Edges that passed the edge checks.
        classes: Class ids each node's outputs can carry (empty when the graph has a cycle).
        order: Topological order of the nodes (empty when the graph has a cycle).
    """

    issues: list[ValidationIssue] = field(default_factory=list)
    blocks: dict[str, BlockType[Any]] = field(default_factory=dict)
    params: dict[str, BaseModel] = field(default_factory=dict)
    edges: list[Edge] = field(default_factory=list)
    classes: dict[str, frozenset[str]] = field(default_factory=dict)
    order: tuple[str, ...] = ()

    @property
    def is_valid(self) -> bool:
        """Tell whether no issue was found.

        Returns:
            ``True`` for a valid workflow.
        """
        return not self.issues

    def context(self, node: Node) -> BlockContext:
        """Build the block context of a node from the classes computed so far.

        Args:
            node: The node.

        Returns:
            Its context.
        """
        input_classes = frozenset(
            class_id
            for edge in self.edges
            if edge.target.node == node.id and self.input_carries_classes(edge)
            for class_id in self.classes.get(edge.source.node, frozenset())
        )
        used = frozenset(class_id for class_id in node.class_set or () if class_id is not None)
        return BlockContext(node.id, used, input_classes)

    def input_carries_classes(self, edge: Edge) -> bool:
        """Tell whether an edge feeds a class-carrying input.

        Args:
            edge: A checked edge.

        Returns:
            ``True`` when the target port's kind refers to classes.
        """
        port = self.blocks[edge.target.node].spec.input_port(edge.target.port)
        return port is not None and port.kind in CLASS_KINDS


def pydantic_issues(node_id: str, error: ValidationError) -> list[ValidationIssue]:
    """Turn a parameter validation error into issues.

    Args:
        node_id: Node whose parameters failed.
        error: The pydantic error.

    Returns:
        One ``INVALID_PARAMS`` issue per error, with the parameter path (``param`` is unset for an
        error on the whole parameter object).
    """
    issues = []
    for item in error.errors():
        path = ".".join(str(part) for part in item["loc"])
        issues.append(
            ValidationIssue(
                Code.INVALID_PARAMS,
                f"parameter {path or '(root)'}: {item['msg']}",
                node_id=node_id,
                param=path or None,
            )
        )
    return issues


def check_nodes(workflow: Workflow, registry: BlockRegistry, analysis: WorkflowAnalysis) -> dict[str, Node]:
    """Check node ids, block references and parameters.

    Args:
        workflow: The workflow.
        registry: Known block types.
        analysis: Collects issues, blocks and parameters.

    Returns:
        Nodes by id (first occurrence of a duplicated id).
    """
    nodes: dict[str, Node] = {}
    for node in workflow.nodes:
        if node.id in nodes:
            analysis.issues.append(
                ValidationIssue(Code.DUPLICATE_NODE_ID, f"node id {node.id} is used twice", node_id=node.id)
            )
            continue
        nodes[node.id] = node
        block = registry.find(node.block)
        if block is None:
            analysis.issues.append(
                ValidationIssue(Code.UNKNOWN_BLOCK, f"block {node.block} is not registered", node_id=node.id)
            )
            continue
        analysis.blocks[node.id] = block
        try:
            analysis.params[node.id] = block.parse_params(node.params)
        except ValidationError as error:
            analysis.issues.extend(pydantic_issues(node.id, error))
    return nodes


def edge_issue(edge: Edge, nodes: dict[str, Node], analysis: WorkflowAnalysis) -> ValidationIssue | None:
    """Check one edge's ends and kinds.

    Args:
        edge: The edge.
        nodes: Nodes by id.
        analysis: Blocks resolved so far.

    Returns:
        The first problem of the edge, or ``None`` when it is fine. An edge touching a node whose
        block is unknown is not checked further (the node already has an issue).
    """
    for end in (edge.source, edge.target):
        if end.node not in nodes:
            return ValidationIssue(
                Code.UNKNOWN_NODE, f"edge {edge.id} refers to missing node {end.node}", edge_id=edge.id
            )
    source_block = analysis.blocks.get(edge.source.node)
    target_block = analysis.blocks.get(edge.target.node)
    if source_block is None or target_block is None:
        return None
    output = source_block.spec.output_port(edge.source.port)
    if output is None:
        return ValidationIssue(
            Code.UNKNOWN_PORT,
            f"{source_block.spec.ref} has no output {edge.source.port!r}",
            node_id=edge.source.node,
            edge_id=edge.id,
            port=edge.source.port,
        )
    target = target_block.spec.input_port(edge.target.port)
    if target is None:
        return ValidationIssue(
            Code.UNKNOWN_PORT,
            f"{target_block.spec.ref} has no input {edge.target.port!r}",
            node_id=edge.target.node,
            edge_id=edge.id,
            port=edge.target.port,
        )
    if target_block.spec.is_source and edge.target.port == GATE_PORT:
        return ValidationIssue(
            Code.BLOCK_RULE,
            f"input block {edge.target.node} cannot be gated",
            node_id=edge.target.node,
            edge_id=edge.id,
            port=edge.target.port,
        )
    if not can_connect(output.kind, target.kind):
        return ValidationIssue(
            Code.KIND_MISMATCH,
            f"cannot connect {output.kind} output to {target.kind} input",
            node_id=edge.target.node,
            edge_id=edge.id,
            port=edge.target.port,
        )
    return None


def check_edges(workflow: Workflow, nodes: dict[str, Node], analysis: WorkflowAnalysis) -> None:
    """Check edge ids, ends, kinds and that each input has at most one edge (unless it is ``multiple``).

    Args:
        workflow: The workflow.
        nodes: Nodes by id.
        analysis: Collects issues and the edges that passed.
    """
    seen_ids: set[str] = set()
    fed: set[tuple[str, str]] = set()
    linked: set[tuple[str, str, str, str]] = set()
    for edge in workflow.edges:
        if edge.id in seen_ids:
            analysis.issues.append(
                ValidationIssue(Code.DUPLICATE_EDGE_ID, f"edge id {edge.id} is used twice", edge_id=edge.id)
            )
            continue
        seen_ids.add(edge.id)
        issue = edge_issue(edge, nodes, analysis)
        if issue is not None:
            analysis.issues.append(issue)
            continue
        if edge.source.node not in analysis.blocks or edge.target.node not in analysis.blocks:
            continue
        target = (edge.target.node, edge.target.port)
        port = analysis.blocks[edge.target.node].spec.input_port(edge.target.port)
        if target in fed and not (port is not None and port.multiple):
            analysis.issues.append(
                ValidationIssue(
                    Code.INPUT_ALREADY_CONNECTED,
                    f"input {edge.target.port!r} of {edge.target.node} already has an edge",
                    node_id=edge.target.node,
                    edge_id=edge.id,
                    port=edge.target.port,
                )
            )
            continue
        pair = (edge.source.node, edge.source.port, *target)
        if pair in linked:
            analysis.issues.append(
                ValidationIssue(
                    Code.DUPLICATE_CONNECTION,
                    f"{edge.source.node}.{edge.source.port} is already connected to "
                    f"{edge.target.node}.{edge.target.port}",
                    node_id=edge.target.node,
                    edge_id=edge.id,
                    port=edge.target.port,
                )
            )
            continue
        linked.add(pair)
        fed.add(target)
        analysis.edges.append(edge)


def check_block_limits(nodes: dict[str, Node], analysis: WorkflowAnalysis) -> None:
    """Report nodes of a block type beyond the most a workflow may hold (for example a second Input).

    The first nodes in document order are kept; each extra node gets an issue.

    Args:
        nodes: Nodes by id.
        analysis: Blocks resolved so far; collects issues.
    """
    seen: dict[BlockRef, int] = {}
    for node_id in nodes:
        block = analysis.blocks.get(node_id)
        if block is None or block.spec.max_per_workflow is None:
            continue
        seen[block.spec.ref] = seen.get(block.spec.ref, 0) + 1
        if seen[block.spec.ref] > block.spec.max_per_workflow:
            analysis.issues.append(
                ValidationIssue(
                    Code.BLOCK_LIMIT_EXCEEDED,
                    f"a workflow can hold at most {block.spec.max_per_workflow} {block.spec.ref} block(s)",
                    node_id=node_id,
                )
            )


def check_required_inputs(nodes: dict[str, Node], analysis: WorkflowAnalysis) -> None:
    """Report required inputs without an edge.

    Args:
        nodes: Nodes by id.
        analysis: Blocks and checked edges; collects issues.
    """
    connected = {(edge.target.node, edge.target.port) for edge in analysis.edges}
    for node_id in nodes:
        block = analysis.blocks.get(node_id)
        if block is None:
            continue
        analysis.issues.extend(
            ValidationIssue(
                Code.REQUIRED_INPUT_MISSING,
                f"required input {port.name!r} of {node_id} is not connected",
                node_id=node_id,
                port=port.name,
            )
            for port in block.spec.inputs
            if port.required and (node_id, port.name) not in connected
        )


def class_set_issues(node: Node, block: BlockType[Any], catalog: ClassCatalog) -> list[ValidationIssue]:
    """Check a node's class set against its block and the project catalog.

    Args:
        node: The node.
        block: Its block type.
        catalog: Project class catalog.

    Returns:
        Problems with the class set. ``None`` entries (model classes that are not used) are skipped;
        at least one entry must name a class.
    """
    if not block.spec.class_slot:
        if node.class_set is None:
            return []
        return [
            ValidationIssue(
                Code.UNEXPECTED_CLASS_SET, f"{block.spec.ref} is not a model slot", node_id=node.id
            )
        ]
    mapped = [class_id for class_id in node.class_set or () if class_id is not None]
    if not mapped:
        return [
            ValidationIssue(Code.EMPTY_CLASS_SET, f"model slot {node.id} has no classes", node_id=node.id)
        ]
    issues: list[ValidationIssue] = []
    if len(set(mapped)) != len(mapped):
        issues.append(
            ValidationIssue(Code.DUPLICATE_CLASS, f"class set of {node.id} repeats a class", node_id=node.id)
        )
    issues.extend(unknown_class_issues(node.id, mapped, catalog))
    return issues


def unknown_class_issues(
    node_id: str, class_ids: Iterable[str], catalog: ClassCatalog
) -> list[ValidationIssue]:
    """Report class ids missing from the catalog.

    Args:
        node_id: Node that refers to the classes.
        class_ids: Ids to check.
        catalog: Project class catalog.

    Returns:
        One ``UNKNOWN_CLASS`` issue per unknown id.
    """
    return [
        ValidationIssue(
            Code.UNKNOWN_CLASS, f"class {class_id!r} is not in the project catalog", node_id=node_id
        )
        for class_id in catalog.unknown(class_ids)
    ]


def check_node_rules(node: Node, catalog: ClassCatalog, analysis: WorkflowAnalysis) -> None:
    """Propagate classes through one node and run its block's own rules.

    Args:
        node: The node, visited in topological order.
        catalog: Project class catalog.
        analysis: Blocks, parameters and classes of upstream nodes; collects issues and classes.
    """
    block = analysis.blocks[node.id]
    context = analysis.context(node)
    params = analysis.params.get(node.id)
    if params is None:
        analysis.classes[node.id] = context.class_set if block.spec.class_slot else context.input_classes
        return
    referenced = block.referenced_classes(params)
    analysis.issues.extend(unknown_class_issues(node.id, referenced, catalog))
    analysis.issues.extend(
        ValidationIssue(
            Code.CLASS_NOT_IN_UPSTREAM,
            f"class {class_id!r} cannot reach {node.id} through its inputs",
            node_id=node.id,
        )
        for class_id in sorted(referenced - context.input_classes)
        if class_id in catalog
    )
    analysis.classes[node.id] = block.output_classes(params, context)
    analysis.issues.extend(
        issue if issue.node_id is not None else replace(issue, node_id=node.id)
        for issue in block.validate(params, context)
    )


def analyze_workflow(
    workflow: Workflow,
    registry: BlockRegistry,
    catalog: ClassCatalog,
    slot_models: Mapping[str, SlotModel] | None = None,
) -> WorkflowAnalysis:
    """Validate a workflow and keep what was learned on the way.

    Args:
        workflow: The workflow.
        registry: Known block types.
        catalog: Project class catalog.
        slot_models: Task and class count of each imported model, by id; model nodes (Detect,
            Classify) are checked against it (see ``model_checks``). Leave it out to skip the checks.

    Returns:
        The analysis; ``issues`` is empty for a valid workflow.
    """
    analysis = WorkflowAnalysis()
    nodes = check_nodes(workflow, registry, analysis)
    check_edges(workflow, nodes, analysis)
    check_required_inputs(nodes, analysis)
    check_block_limits(nodes, analysis)
    for node_id, block in analysis.blocks.items():
        analysis.issues.extend(class_set_issues(nodes[node_id], block, catalog))
        if slot_models is not None:
            analysis.issues.extend(model_issues(nodes[node_id], slot_models))
    checked = Workflow(nodes=tuple(nodes.values()), edges=tuple(analysis.edges))
    back_edges = cycle_edges(checked)
    analysis.issues.extend(
        ValidationIssue(
            Code.CYCLE,
            f"edge {edge.id} from {edge.source.node} to {edge.target.node} closes a cycle",
            node_id=edge.target.node,
            edge_id=edge.id,
        )
        for edge in back_edges
    )
    if back_edges:
        return analysis
    analysis.order = topological_order(checked)
    for node_id in analysis.order:
        if node_id in analysis.blocks:
            check_node_rules(nodes[node_id], catalog, analysis)
    return analysis


def validate_workflow(
    workflow: Workflow,
    registry: BlockRegistry,
    catalog: ClassCatalog,
    slot_models: Mapping[str, SlotModel] | None = None,
) -> list[ValidationIssue]:
    """List every problem of a workflow.

    Args:
        workflow: The workflow.
        registry: Known block types.
        catalog: Project class catalog.
        slot_models: Task and class count of each imported model, by id; leave it out to skip the
            model checks.

    Returns:
        The issues; empty for a valid workflow.
    """
    return analyze_workflow(workflow, registry, catalog, slot_models).issues


def ensure_valid(workflow: Workflow, registry: BlockRegistry, catalog: ClassCatalog) -> WorkflowAnalysis:
    """Validate a workflow and refuse it when it has a problem.

    Args:
        workflow: The workflow.
        registry: Known block types.
        catalog: Project class catalog.

    Returns:
        The analysis of the valid workflow.

    Raises:
        WorkflowValidationError: With every issue, if the workflow is invalid.
    """
    analysis = analyze_workflow(workflow, registry, catalog)
    if analysis.issues:
        raise WorkflowValidationError(analysis.issues)
    return analysis
