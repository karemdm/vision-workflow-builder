import { Graph, layout } from "@dagrejs/dagre";
import { snap } from "./placement";
import type { Point } from "./types";

/** Gap between layers (columns) of the automatic layout (screen spec §4.6). */
export const LAYER_GAP = 80;

/** Gap between two nodes of one layer. */
export const ROW_GAP = 24;

/** A node to lay out: its id and the size of its box. */
export interface LayoutBox {
  id: string;
  width: number;
  height: number;
}

/** A connection between two nodes to lay out, by node id. */
export interface LayoutLink {
  source: string;
  target: string;
}

/**
 * Finds the top-left corner of points.
 * @param points - The points (at least one).
 * @returns The smallest x and y.
 */
export function corner(points: readonly Point[]): Point {
  return { x: Math.min(...points.map((point) => point.x)), y: Math.min(...points.map((point) => point.y)) };
}

/**
 * Tidy up (screen spec §4.6): a layered left-to-right layout with dagre, inputs left and outputs right, 80 units
 * between layers and 24 between rows. Links to nodes outside the boxes are ignored.
 * @param boxes - The nodes to lay out.
 * @param links - The connections between them.
 * @param origin - Where the top-left corner of the laid-out group goes.
 * @returns The top-left corner of each box, snapped to the grid; empty when there is no box.
 */
export function tidyPositions(boxes: readonly LayoutBox[], links: readonly LayoutLink[], origin: Point = { x: 0, y: 0 }): Map<string, Point> {
  if (boxes.length === 0) {
    return new Map();
  }
  const ids = new Set(boxes.map((box) => box.id));
  const graph = new Graph();
  graph.setGraph({ rankdir: "LR", ranksep: LAYER_GAP, nodesep: ROW_GAP, marginx: 0, marginy: 0 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const box of boxes) {
    graph.setNode(box.id, { width: box.width, height: box.height });
  }
  for (const link of links) {
    if (ids.has(link.source) && ids.has(link.target)) {
      graph.setEdge(link.source, link.target);
    }
  }
  layout(graph);
  const placed = boxes.map((box): [string, Point] => {
    const centre = graph.node(box.id) as Point;
    return [box.id, { x: centre.x - box.width / 2, y: centre.y - box.height / 2 }];
  });
  const start = corner(placed.map(([, point]) => point));
  return new Map(placed.map(([id, point]) => [id, snap({ x: point.x - start.x + origin.x, y: point.y - start.y + origin.y })]));
}
