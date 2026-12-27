/**
 * Turns the saved canvas document (13-slice1-contracts §8.1) and the block catalogue into the drawable graph of
 * `graph/`: nodes in run order with their catalogue ports, and edges in run order. Pure: no React.
 */
import { snap } from "../graph/placement";
import { LAYER_GAP, ROW_GAP, tidyPositions } from "../graph/tidyLayout";
import type { GraphEdge, GraphModel, GraphNode, GraphPort, Point } from "../graph/types";
import type { PipelineBlockType, PipelineDocument, PipelineNode, PipelinePort } from "../pipeline/pipelineApi";

/** Node width in canvas units; the same value as the `--node-w` token. */
export const NODE_WIDTH = 240;

/** Height of the head, the type line, the body and the padding of a node. */
const NODE_HEAD = 104;

/** Height of one row of ports. */
const PORT_ROW = 28;

/** A node of the document together with its catalogue block. */
export interface CanvasNode {
  /** The document node. */
  node: PipelineNode;
  /** The catalogue block; undefined when the block is not installed in this version of the application. */
  block: PipelineBlockType | undefined;
}

/** The graph of a canvas document and what the views need besides it. */
export interface CanvasGraph {
  model: GraphModel;
  /** The document node and block of each node id. */
  nodes: ReadonlyMap<string, CanvasNode>;
  /** The place of each node among the blocks of its type, in saved order, to number default titles ("Import 2"). */
  ordinals: ReadonlyMap<string, number>;
}

/**
 * Looks up the catalogue block of a pinned reference.
 * @param catalogue - The catalogue.
 * @param ref - A pinned `type@version`.
 * @returns The block, or undefined when the catalogue has none.
 */
export function findBlock(catalogue: readonly PipelineBlockType[], ref: string): PipelineBlockType | undefined {
  return catalogue.find((block) => `${block.type}@${block.version}` === ref);
}

/**
 * Orders the nodes so every node comes after its sources (Kahn's algorithm); ties and the nodes of a cycle keep the
 * saved order.
 * @param nodes - The document nodes.
 * @param edges - The document edges.
 * @returns The node ids in run order.
 */
export function runOrder(nodes: readonly PipelineNode[], edges: readonly { source: { node: string }; target: { node: string } }[]): string[] {
  const ids = nodes.map((node) => node.id);
  const pending = new Map<string, number>(ids.map((id) => [id, 0]));
  edges.forEach((edge) => pending.set(edge.target.node, (pending.get(edge.target.node) ?? 0) + 1));
  const placed: string[] = [];
  let next = ids.find((id) => pending.get(id) === 0);
  while (next !== undefined) {
    const current = next;
    placed.push(current);
    edges.filter((edge) => edge.source.node === current).forEach((edge) => pending.set(edge.target.node, (pending.get(edge.target.node) ?? 1) - 1));
    next = ids.find((id) => !placed.includes(id) && pending.get(id) === 0);
  }
  return [...placed, ...ids.filter((id) => !placed.includes(id))];
}

/**
 * Reads a saved position: `ui.position` `{x, y}`.
 * @param ui - The node's `ui` object.
 * @returns The position, or undefined when the node has none.
 */
export function savedPosition(ui: Record<string, unknown>): Point | undefined {
  const holder = typeof ui.position === "object" && ui.position !== null ? (ui.position as Record<string, unknown>) : ui;
  const { x, y } = holder;
  return typeof x === "number" && typeof y === "number" && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : undefined;
}

/**
 * The drawn height of a node of a block, so the layout leaves room between rows.
 * @param inputs - Number of input ports.
 * @param outputs - Number of output ports.
 * @returns The height in canvas units.
 */
export function nodeHeight(inputs: number, outputs: number): number {
  return NODE_HEAD + Math.max(inputs, outputs) * PORT_ROW;
}

/**
 * A catalogue port as a graph port.
 * @param port - The catalogue port.
 * @returns The graph port.
 */
function graphPort(port: PipelinePort): GraphPort {
  return { name: port.name, kind: port.kind, many: port.many, required: port.required };
}

/**
 * Places the nodes that have no saved position with the layered layout, to the right of the placed ones.
 * @param nodes - The nodes in run order, with saved positions where they have one.
 * @param edges - The edges.
 * @returns The position of every node.
 */
function withLayout(nodes: readonly { node: GraphNode; saved: Point | undefined }[], edges: readonly GraphEdge[]): Map<string, Point> {
  const unplaced = nodes.filter((entry) => entry.saved === undefined).map((entry) => entry.node);
  const placed = nodes.flatMap((entry) => (entry.saved === undefined ? [] : [entry.saved]));
  const right = placed.length === 0 ? 0 : snap({ x: Math.max(...placed.map((point) => point.x)) + NODE_WIDTH + LAYER_GAP, y: 0 }).x;
  const boxes = unplaced.map((node) => ({ id: node.id, width: NODE_WIDTH, height: nodeHeight(node.inputs.length, node.outputs.length) }));
  const laid = tidyPositions(boxes, edges.map((edge) => ({ source: edge.source.node, target: edge.target.node })), { x: right, y: 0 });
  return new Map(nodes.map((entry) => [entry.node.id, entry.saved ?? laid.get(entry.node.id) ?? { x: right, y: ROW_GAP }]));
}

/**
 * Builds the graph to draw: catalogue ports per node, run order, saved positions (a node without one goes to the
 * layered layout). Edges that end at a node the document does not hold are left out.
 * @param document - The canvas document.
 * @param catalogue - The block catalogue.
 * @returns The graph model with the document node and block of each id.
 */
export function buildCanvasGraph(document: PipelineDocument, catalogue: readonly PipelineBlockType[]): CanvasGraph {
  const known = new Set(document.nodes.map((node) => node.id));
  const links = document.edges.filter((edge) => known.has(edge.source.node) && known.has(edge.target.node));
  const counts = new Map<string, number>();
  const ordinals = new Map<string, number>();
  const entries = new Map<string, CanvasNode>();
  const drawn = document.nodes.map((node) => {
    const block = findBlock(catalogue, node.block);
    const type = block?.type ?? node.block;
    counts.set(type, (counts.get(type) ?? 0) + 1);
    ordinals.set(node.id, counts.get(type) ?? 1);
    entries.set(node.id, { node, block });
    const inputs = (block?.ports.inputs ?? []).map(graphPort);
    const outputs = (block?.ports.outputs ?? []).map(graphPort);
    const graphNode: GraphNode = { id: node.id, type: node.block, title: node.title ?? "", position: { x: 0, y: 0 }, inputs, outputs };
    return { node: graphNode, saved: savedPosition(node.ui) };
  });
  const edges: GraphEdge[] = links.map((edge) => ({ id: edge.id, source: { ...edge.source }, target: { ...edge.target }, dashed: edge.binding === "current" }));
  const positions = withLayout(drawn, edges);
  const rank = new Map(runOrder(document.nodes, links).map((id, index) => [id, index] as const));
  const ordered = [...drawn].sort((a, b) => (rank.get(a.node.id) ?? 0) - (rank.get(b.node.id) ?? 0));
  const sortedEdges = [...edges].sort((a, b) => (rank.get(a.source.node) ?? 0) - (rank.get(b.source.node) ?? 0) || (rank.get(a.target.node) ?? 0) - (rank.get(b.target.node) ?? 0));
  return {
    model: { nodes: ordered.map(({ node }) => ({ ...node, position: positions.get(node.id) ?? node.position })), edges: sortedEdges },
    nodes: entries,
    ordinals,
  };
}
