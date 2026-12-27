import { nearestFree, type Box } from "../graph/placement";
import { LAYER_GAP, ROW_GAP } from "../graph/tidyLayout";
import type { Point } from "../graph/types";
import { latestVersions, indexByRef } from "./blockCatalog";
import type { BlockType, DocumentEdge, DocumentNode, WorkflowDocument } from "./workflowApi";

/** Node width in canvas units; the same value as the `--node-w` token. */
export const NODE_WIDTH = 240;

/** Height of the title and type lines of a node, with its padding. */
const NODE_HEAD = 72;

/** Height of one row of ports. */
const PORT_ROW = 28;

/** Height of the classes line of a model slot. */
const CLASSES_LINE = 20;

/** Kind of a port that the catalog does not declare (unknown block or unknown port). */
export const UNKNOWN_KIND = "unknown";

/** Another port at the far end of a connection. */
export interface PortLink {
  node: string;
  port: string;
}

/** A port ready to draw. */
export interface PortView {
  name: string;
  kind: string;
  /** Whether the port must be connected; null when the catalog does not declare the port (unknown). */
  required: boolean | null;
  links: PortLink[];
}

/** A node ready to draw: its block (if the catalog knows it), ports with their links and its layout box. */
export interface NodeView {
  id: string;
  /** Pinned `type@version` as saved. */
  ref: string;
  type: string;
  version: number;
  /** The catalog block; undefined for a block that is not installed. */
  block: BlockType | undefined;
  /** The user's label (`ui.label`), when the node has one. */
  label: string | undefined;
  /** A newer version of this block type, when the catalog has one. */
  newerVersion: number | undefined;
  /** The Detect class set: project class ids by model class index; null = that model class is not used. */
  classSet: (string | null)[] | null;
  params: Record<string, unknown>;
  inputs: PortView[];
  outputs: PortView[];
  x: number;
  y: number;
}

/** The graph of a document: nodes in topological order, and its edges. */
export interface GraphView {
  nodes: NodeView[];
  edges: DocumentEdge[];
}

/**
 * Splits a pinned block reference.
 * @param ref - Text such as "nms@1".
 * @returns The type and the version (0 when the text has no valid "@n").
 */
export function splitRef(ref: string): { type: string; version: number } {
  const at = ref.lastIndexOf("@");
  const version = at < 0 ? Number.NaN : Number(ref.slice(at + 1));
  return Number.isInteger(version) ? { type: ref.slice(0, at), version } : { type: ref, version: 0 };
}

/**
 * Orders the nodes so every node comes after its sources (Kahn's algorithm); ties keep the saved order. Nodes of a
 * cycle, which a valid workflow never has, follow in saved order.
 * @param nodes - The document nodes.
 * @param edges - The document edges.
 * @returns The node ids in topological order.
 */
export function topologicalOrder(nodes: readonly DocumentNode[], edges: readonly DocumentEdge[]): string[] {
  const ids = nodes.map((node) => node.id);
  const pending = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const edge of edges) {
    const count = pending.get(edge.target.node);
    if (count !== undefined && pending.has(edge.source.node)) {
      pending.set(edge.target.node, count + 1);
    }
  }
  const placed = new Set<string>();
  let next = ids.find((id) => pending.get(id) === 0);
  while (next !== undefined) {
    placed.add(next);
    for (const edge of edges) {
      const count = pending.get(edge.target.node);
      if (edge.source.node === next && count !== undefined) {
        pending.set(edge.target.node, count - 1);
      }
    }
    next = ids.find((id) => !placed.has(id) && pending.get(id) === 0);
  }
  return [...placed, ...ids.filter((id) => !placed.has(id))];
}

/**
 * Gives every node a layer: one more than its deepest source. A cycle stops the climb after as many rounds as there
 * are nodes.
 * @param nodes - The document nodes.
 * @param edges - The document edges.
 * @returns The layer of each node id.
 */
export function layersOf(nodes: readonly DocumentNode[], edges: readonly DocumentEdge[]): Map<string, number> {
  const layers = new Map<string, number>(nodes.map((node) => [node.id, 0] as const));
  for (let round = 0; round < nodes.length; round += 1) {
    let changed = false;
    for (const edge of edges) {
      const from = layers.get(edge.source.node);
      const to = layers.get(edge.target.node);
      if (from !== undefined && to !== undefined && to < from + 1) {
        layers.set(edge.target.node, from + 1);
        changed = true;
      }
    }
    if (!changed) {
      break;
    }
  }
  return layers;
}

/**
 * Reads a saved position: `ui.position` `{x, y}`, or `ui.x` and `ui.y`.
 * @param ui - The node's `ui` object.
 * @returns The position, or undefined when the node has none.
 */
export function savedPosition(ui: Record<string, unknown>): Point | undefined {
  const holder = typeof ui.position === "object" && ui.position !== null ? (ui.position as Record<string, unknown>) : ui;
  const { x, y } = holder;
  return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
}

/**
 * Estimates the drawn height of a node, so the automatic layout leaves room between rows.
 * @param node - The node, or the ports of a block about to be added.
 * @returns The height in canvas units.
 */
export function nodeHeight(node: { inputs: readonly unknown[]; outputs: readonly unknown[]; classSet: readonly (string | null)[] | null }): number {
  const rows = Math.max(node.inputs.length, node.outputs.length);
  return NODE_HEAD + rows * PORT_ROW + (node.classSet === null ? 0 : CLASSES_LINE);
}

/**
 * Builds the ports of one side of a node: the catalog's, then any port an edge uses that the catalog does not
 * declare (so its edge can still be drawn).
 * @param declared - Ports of the catalog block (none for an unknown block).
 * @param used - Names of the ports the edges use on this side, with their links.
 * @returns The ports.
 */
function portsOf(declared: readonly { name: string; kind: string; required: boolean }[], used: Map<string, PortLink[]>): PortView[] {
  const ports = declared.map((port) => ({ ...port, links: used.get(port.name) ?? [] }));
  const extra = [...used.keys()].filter((name) => !declared.some((port) => port.name === name));
  return [...ports, ...extra.map((name) => ({ name, kind: UNKNOWN_KIND, required: null, links: used.get(name) ?? [] }))];
}

/**
 * Groups the edges of a node by its port on one side.
 * @param edges - Every edge.
 * @param nodeId - The node.
 * @param side - "input" for edges that end at the node, "output" for those that start there.
 * @returns The links of each port name.
 */
function linksOf(edges: readonly DocumentEdge[], nodeId: string, side: "input" | "output"): Map<string, PortLink[]> {
  const links = new Map<string, PortLink[]>();
  for (const edge of edges) {
    const [own, other] = side === "input" ? [edge.target, edge.source] : [edge.source, edge.target];
    if (own.node === nodeId) {
      links.set(own.port, [...(links.get(own.port) ?? []), { node: other.node, port: other.port }]);
    }
  }
  return links;
}

/**
 * Builds the graph to draw: catalog ports and links per node, topological order, and positions. Saved positions are
 * kept; a node without one goes to the column of its layer (layered left-to-right layout, screen spec §4.6).
 * @param document - The workflow document.
 * @param catalog - The block catalog.
 * @returns The nodes in topological order and the edges between known nodes, in run order.
 */
export function buildGraph(document: WorkflowDocument, catalog: readonly BlockType[]): GraphView {
  const blocks = indexByRef(catalog);
  const latest = latestVersions(catalog);
  const known = new Set(document.nodes.map((node) => node.id));
  const edges = document.edges.filter((edge) => known.has(edge.source.node) && known.has(edge.target.node));
  const layers = layersOf(document.nodes, edges);
  const byId = new Map(document.nodes.map((node) => [node.id, node] as const));
  const nextY = new Map<number, number>();
  const nodes = topologicalOrder(document.nodes, edges).map((id): NodeView => {
    const node = byId.get(id) as DocumentNode;
    const { type, version } = splitRef(node.block);
    const block = blocks.get(node.block);
    const newest = latest.get(type) ?? 0;
    const view: NodeView = {
      id,
      ref: node.block,
      type,
      version,
      block,
      label: typeof node.ui.label === "string" && node.ui.label.trim() !== "" ? node.ui.label : undefined,
      newerVersion: newest > version ? newest : undefined,
      classSet: node.class_set,
      params: node.params,
      inputs: portsOf(block?.inputs ?? [], linksOf(edges, id, "input")),
      outputs: portsOf(block?.outputs ?? [], linksOf(edges, id, "output")),
      x: 0,
      y: 0,
    };
    const layer = layers.get(id) ?? 0;
    const y = nextY.get(layer) ?? 0;
    nextY.set(layer, y + nodeHeight(view) + ROW_GAP);
    const position = savedPosition(node.ui) ?? { x: layer * (NODE_WIDTH + LAYER_GAP), y };
    return { ...view, ...position };
  });
  // Edges in run order (by their source block, then their target block), so Tab and the list view visit them so.
  const rank = new Map(nodes.map((view, index) => [view.id, index] as const));
  const order = (edge: DocumentEdge): [number, number] => [rank.get(edge.source.node) ?? 0, rank.get(edge.target.node) ?? 0];
  const sorted = [...edges].sort((a, b) => {
    const [aSource, aTarget] = order(a);
    const [bSource, bTarget] = order(b);
    return aSource - bSource || aTarget - bTarget;
  });
  return { nodes, edges: sorted };
}

/**
 * The boxes of the blocks of a document.
 * @param document - The document.
 * @param catalog - The block catalog (the height of a block depends on its ports).
 * @returns The box of each node, by node id.
 */
export function blockBoxes(document: WorkflowDocument, catalog: readonly BlockType[]): Map<string, Box> {
  return new Map(buildGraph(document, catalog).nodes.map((view) => [view.id, { x: view.x, y: view.y, width: NODE_WIDTH, height: nodeHeight(view) }]));
}

/**
 * Finds a free spot for a new block near a point (screen spec §4.1): the nearest one that keeps one grid step (24
 * units) between its box and every other block, so blocks never sit flush against each other.
 * @param document - The document.
 * @param catalog - The block catalog (the height of a block depends on its ports).
 * @param point - The wished spot.
 * @param block - The block to place.
 * @returns The spot, snapped to the grid.
 */
export function freeSpot(document: WorkflowDocument, catalog: readonly BlockType[], point: Point, block: BlockType): Point {
  const height = nodeHeight({ inputs: block.inputs, outputs: block.outputs, classSet: block.class_slot ? [] : null });
  return nearestFree([...blockBoxes(document, catalog).values()], point, { width: NODE_WIDTH, height });
}
