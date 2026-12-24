import { MarkerType, type Edge } from "@xyflow/react";
import type { TFunction } from "i18next";
import type { BlockFlowNode } from "./BlockNode";
import type { GraphView } from "./graphModel";
import { K, blockTypeName, linkText, nodeTitle, titlesOf } from "./nodeText";

/** Size of the arrowhead at the target end of an edge. */
const ARROW_SIZE = 16;

/**
 * Turns the graph into React Flow nodes, in topological order so Tab visits them in the order they run, each named by
 * its title and block type. The nodes are read-only: not draggable, not connectable, not deletable.
 * @param graph - The graph.
 * @param t - The translation function.
 * @returns The nodes.
 */
export function toFlowNodes(graph: GraphView, t: TFunction): BlockFlowNode[] {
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
      draggable: false,
      connectable: false,
      deletable: false,
    };
  });
}

/**
 * Turns the graph's edges into React Flow edges: a bezier from the output port to the input port with an arrowhead,
 * highlighted when one of its ends is selected.
 * @param graph - The graph.
 * @param selected - Ids of the selected nodes.
 * @param t - The translation function, for the edges' accessible names ("Block › port to Block › port").
 * @returns The edges.
 */
export function toFlowEdges(graph: GraphView, selected: ReadonlySet<string>, t: TFunction): Edge[] {
  const titles = titlesOf(graph.nodes, t);
  return graph.edges.map((edge) => {
    const active = selected.has(edge.source.node) || selected.has(edge.target.node);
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
      focusable: false,
      selectable: false,
      deletable: false,
    };
  });
}
