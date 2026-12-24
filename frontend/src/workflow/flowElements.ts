import { MarkerType, type Edge } from "@xyflow/react";
import type { TFunction } from "i18next";
import type { BlockFlowNode } from "./BlockNode";
import type { GraphView } from "./graphModel";
import { K, blockTypeName, linkText, nodeTitle, titlesOf } from "./nodeText";
import type { Selection } from "./useGraphEditor";

/** Size of the arrowhead at the target end of an edge. */
const ARROW_SIZE = 16;

/**
 * Turns the graph into React Flow nodes, in topological order so Tab visits them in the order they run, each named by
 * its title and block type. They move and connect unless the workflow is read-only; React Flow never deletes them
 * (the editor does, so the deletion is one undo step).
 * @param graph - The graph.
 * @param t - The translation function.
 * @param readOnly - Whether the workflow is read-only.
 * @returns The nodes.
 */
export function toFlowNodes(graph: GraphView, t: TFunction, readOnly = true): BlockFlowNode[] {
  const titles = titlesOf(graph.nodes, t);
  return graph.nodes.map((view) => {
    const title = nodeTitle(view, t);
    const type = blockTypeName(view, t);
    return {
      id: view.id,
      type: "block",
      position: { x: view.x, y: view.y },
      data: { view, titles },
      // The block type is said only when the title does not already say it.
      ariaLabel: title === type ? title : t(`${K}.node.aria`, { title, type }),
      draggable: !readOnly,
      connectable: !readOnly,
      deletable: false,
    };
  });
}

/**
 * Turns the graph's edges into React Flow edges: a bezier from the output port to the input port with an arrowhead,
 * highlighted when it or one of its ends is selected. Edges take focus (after the blocks) and can be selected.
 * @param graph - The graph.
 * @param selection - The selected blocks and edges.
 * @param t - The translation function, for the edges' accessible names ("Block › port to Block › port").
 * @returns The edges.
 */
export function toFlowEdges(graph: GraphView, selection: Selection, t: TFunction): Edge[] {
  const titles = titlesOf(graph.nodes, t);
  return graph.edges.map((edge) => {
    const selected = selection.edges.has(edge.id);
    const active = selected || selection.nodes.has(edge.source.node) || selection.nodes.has(edge.target.node);
    return {
      id: edge.id,
      source: edge.source.node,
      sourceHandle: edge.source.port,
      target: edge.target.node,
      targetHandle: edge.target.port,
      ariaLabel: t(`${K}.edge.aria`, { source: linkText(edge.source, titles, t), target: linkText(edge.target, titles, t) }),
      className: active ? "wf-edge wf-edge--active" : "wf-edge",
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: ARROW_SIZE,
        height: ARROW_SIZE,
        color: active ? "var(--accent)" : "var(--edge)",
      },
      selected,
      focusable: true,
      selectable: true,
      deletable: false,
    };
  });
}

/**
 * Brings React Flow's nodes up to date with a new graph and selection, keeping what React Flow measured, so an edit
 * does not make every node disappear until it is measured again.
 * @param previous - The nodes React Flow has now.
 * @param next - The nodes of the new graph.
 * @param selected - Ids of the selected nodes.
 * @returns The nodes to give React Flow.
 */
export function mergeNodes(previous: readonly BlockFlowNode[], next: readonly BlockFlowNode[], selected: ReadonlySet<string>): BlockFlowNode[] {
  const before = new Map(previous.map((node) => [node.id, node] as const));
  return next.map((node) => ({ ...node, measured: before.get(node.id)?.measured, selected: selected.has(node.id) }));
}
