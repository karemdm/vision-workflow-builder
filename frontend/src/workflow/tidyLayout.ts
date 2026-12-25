import { Graph, layout } from "@dagrejs/dagre";
import { moveNodes } from "./graphEdit";
import { snap, type Point } from "./placement";
import { LAYER_GAP, NODE_WIDTH, ROW_GAP, buildGraph, nodeHeight, savedPosition } from "./graphModel";
import type { BlockType, WorkflowDocument } from "./workflowApi";

/**
 * Tidy up (screen spec §4.6): a layered left-to-right layout with dagre, inputs left and outputs right, 80 units
 * between layers and 24 between rows, applied to a selection or to everything.
 * @param document - The document.
 * @param catalog - The block catalog (node heights depend on their ports).
 * @param only - The nodes to lay out; all of them when empty or absent. A selection keeps its top-left corner.
 * @returns The new document; the same one when nothing moved.
 */
export function tidyLayout(document: WorkflowDocument, catalog: readonly BlockType[], only?: ReadonlySet<string>): WorkflowDocument {
  const views = buildGraph(document, catalog).nodes.filter((view) => only === undefined || only.size === 0 || only.has(view.id));
  if (views.length === 0) {
    return document;
  }
  const ids = new Set(views.map((view) => view.id));
  const graph = new Graph();
  graph.setGraph({ rankdir: "LR", ranksep: LAYER_GAP, nodesep: ROW_GAP, marginx: 0, marginy: 0 });
  graph.setDefaultEdgeLabel(() => ({}));
  const heights = new Map<string, number>();
  for (const view of views) {
    heights.set(view.id, nodeHeight(view));
    graph.setNode(view.id, { width: NODE_WIDTH, height: nodeHeight(view) });
  }
  for (const edge of document.edges) {
    if (ids.has(edge.source.node) && ids.has(edge.target.node)) {
      graph.setEdge(edge.source.node, edge.target.node);
    }
  }
  layout(graph);
  const placed = views.map((view): [string, Point] => {
    const centre = graph.node(view.id) as Point;
    return [view.id, { x: centre.x - NODE_WIDTH / 2, y: centre.y - (heights.get(view.id) ?? 0) / 2 }];
  });
  const origin = only === undefined || only.size === 0 ? { x: 0, y: 0 } : corner(views.map((view) => savedPosition(document.nodes.find((node) => node.id === view.id)?.ui ?? {}) ?? view));
  const start = corner(placed.map(([, point]) => point));
  return moveNodes(document, new Map(placed.map(([id, point]) => [id, snap({ x: point.x - start.x + origin.x, y: point.y - start.y + origin.y })])));
}

/**
 * Finds the top-left corner of points.
 * @param points - The points (at least one).
 * @returns The smallest x and y.
 */
function corner(points: readonly Point[]): Point {
  return { x: Math.min(...points.map((point) => point.x)), y: Math.min(...points.map((point) => point.y)) };
}

/**
 * Tells whether a document has a node without a saved position; such a document (a template, or one made outside
 * the editor) is tidied once when it opens.
 * @param document - The document.
 * @returns True when a node has no position.
 */
export function needsLayout(document: WorkflowDocument): boolean {
  return document.nodes.some((node) => savedPosition(node.ui) === undefined);
}
