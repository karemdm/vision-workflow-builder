import { ADD_OFFSET, boundingBox, nearestFree } from "../graph/placement";
import { corner, tidyPositions } from "../graph/tidyLayout";
import type { Point } from "../graph/types";
import { indexByRef } from "./blockCatalog";
import { NODE_WIDTH, blockBoxes, buildGraph, freeSpot, nodeHeight, savedPosition, topologicalOrder } from "./graphModel";
import type { BlockType, DocumentEdge, DocumentNode, Endpoint, WorkflowDocument } from "./workflowApi";

/**
 * Pure edits of a workflow document (screen spec §4.1–4.6): each takes a document and returns a new one, never
 * changing its input, so the undo history can keep every state and the inspector, validation and save can plug in.
 */

/** Gap between a block and the block added after it. */
export const AFTER_GAP = 80;

/** Kind conversions an edge may make (the server's `ADAPTERS`): source kind → target kind. */
const ADAPTERS: ReadonlySet<string> = new Set(["instances>detections"]);

/** Why a connection is refused. */
export type ConnectProblem = "self" | "unknown" | "kind" | "loop";

/** The answer of {@link checkConnection}. */
export interface ConnectCheck {
  ok: boolean;
  problem?: ConnectProblem;
  /** Kinds of both ends, when they are known. */
  sourceKind?: string;
  targetKind?: string;
  /** The edge the connection replaces (one connection per input). */
  replaces?: DocumentEdge;
  /** Whether the edge converts the kind (`instances → detections`). */
  adapter?: boolean;
}

/** A port of another block the connect list offers (screen spec §4.2). */
export interface ConnectOption {
  /** The other end. */
  endpoint: Endpoint;
  kind: string;
  /** The check of the edge from the output end to the input end. */
  check: ConnectCheck;
}

/**
 * Tells whether an output of one kind may feed an input of another.
 * @param source - Kind of the output.
 * @param target - Kind of the input.
 * @returns True when the kinds match or an adapter exists.
 */
export function kindsConnect(source: string, target: string): boolean {
  return source === target || ADAPTERS.has(`${source}>${target}`);
}

/**
 * Finds the kind of a port in the catalog.
 * @param document - The document.
 * @param blocks - The catalog by reference.
 * @param endpoint - The node and port.
 * @param side - "input" or "output".
 * @returns The kind, or undefined for an unknown node, block or port.
 */
export function portKind(document: WorkflowDocument, blocks: ReadonlyMap<string, BlockType>, endpoint: Endpoint, side: "input" | "output"): string | undefined {
  const node = document.nodes.find((candidate) => candidate.id === endpoint.node);
  const block = node === undefined ? undefined : blocks.get(node.block);
  const ports = side === "input" ? block?.inputs : block?.outputs;
  return ports?.find((port) => port.name === endpoint.port)?.kind;
}

/**
 * Tells whether a node can be reached from another by following edges.
 * @param edges - The edges.
 * @param from - The start node.
 * @param to - The node looked for.
 * @returns True when a path exists.
 */
function reaches(edges: readonly DocumentEdge[], from: string, to: string): boolean {
  const seen = new Set<string>();
  const queue = [from];
  for (let current = queue.pop(); current !== undefined; current = queue.pop()) {
    if (current === to) {
      return true;
    }
    if (!seen.has(current)) {
      seen.add(current);
      queue.push(...edges.filter((edge) => edge.source.node === current).map((edge) => edge.target.node));
    }
  }
  return false;
}

/**
 * Checks a connection from an output to an input before it is made (screen spec §3.6 instant checks, §4.2): both
 * ports exist, the kinds fit, and no loop appears. An input that is already connected is replaced.
 * @param document - The document.
 * @param blocks - The catalog by reference.
 * @param source - The output end.
 * @param target - The input end.
 * @returns The answer.
 */
export function checkConnection(document: WorkflowDocument, blocks: ReadonlyMap<string, BlockType>, source: Endpoint, target: Endpoint): ConnectCheck {
  if (source.node === target.node) {
    return { ok: false, problem: "self" };
  }
  const sourceKind = portKind(document, blocks, source, "output");
  const targetKind = portKind(document, blocks, target, "input");
  if (sourceKind === undefined || targetKind === undefined) {
    return { ok: false, problem: "unknown", sourceKind, targetKind };
  }
  if (!kindsConnect(sourceKind, targetKind)) {
    return { ok: false, problem: "kind", sourceKind, targetKind };
  }
  if (reaches(document.edges, target.node, source.node)) {
    return { ok: false, problem: "loop", sourceKind, targetKind };
  }
  const replaces = document.edges.find((edge) => edge.target.node === target.node && edge.target.port === target.port);
  return { ok: true, sourceKind, targetKind, replaces, adapter: sourceKind !== targetKind };
}

/**
 * Makes an id that no element of a list has yet: the base, then base_2, base_3...
 * @param taken - The ids in use.
 * @param base - The wished id.
 * @returns The id.
 */
function freeId(taken: ReadonlySet<string>, base: string): string {
  let id = base;
  for (let count = 2; taken.has(id); count += 1) {
    id = `${base}_${count}`;
  }
  return id;
}

/**
 * Connects an output to an input, replacing the input's current connection. Connecting what is already connected
 * changes nothing.
 * @param document - The document.
 * @param source - The output end.
 * @param target - The input end.
 * @returns The new document.
 */
export function connect(document: WorkflowDocument, source: Endpoint, target: Endpoint): WorkflowDocument {
  const into = (edge: DocumentEdge): boolean => edge.target.node === target.node && edge.target.port === target.port;
  const same = document.edges.find(into);
  if (same !== undefined && same.source.node === source.node && same.source.port === source.port) {
    return document;
  }
  const kept = document.edges.filter((edge) => !into(edge));
  const id = freeId(new Set(kept.map((edge) => edge.id)), `${source.node}.${source.port}-${target.node}.${target.port}`);
  return { ...document, edges: [...kept, { id, source: { ...source }, target: { ...target } }] };
}

/**
 * Removes nodes (with their edges) and edges.
 * @param document - The document.
 * @param nodeIds - The nodes to remove.
 * @param edgeIds - The edges to remove.
 * @returns The new document.
 */
export function removeElements(document: WorkflowDocument, nodeIds: ReadonlySet<string>, edgeIds: ReadonlySet<string>): WorkflowDocument {
  return {
    ...document,
    nodes: document.nodes.filter((node) => !nodeIds.has(node.id)),
    edges: document.edges.filter((edge) => !edgeIds.has(edge.id) && !nodeIds.has(edge.source.node) && !nodeIds.has(edge.target.node)),
  };
}

/**
 * Adds a block at a point (moved to a free spot); a block with a class slot starts with no class.
 * @param document - The document.
 * @param catalog - The block catalog.
 * @param block - The catalog block.
 * @param point - Where to place it.
 * @returns The new document and the id of the new node.
 */
export function addNode(document: WorkflowDocument, catalog: readonly BlockType[], block: BlockType, point: Point): { document: WorkflowDocument; id: string } {
  const id = freeId(new Set(document.nodes.map((node) => node.id)), block.type);
  const position = freeSpot(document, catalog, point, block);
  const node: DocumentNode = { id, block: block.ref, params: {}, class_set: block.class_slot ? [] : null, ui: { position } };
  return { document: { ...document, nodes: [...document.nodes, node] }, id };
}

/**
 * Writes new positions into the nodes' `ui.position` (never their params, so results and cache keys stay the same).
 * @param document - The document.
 * @param positions - The new position of each moved node.
 * @returns The new document; the same one when nothing moved.
 */
export function moveNodes(document: WorkflowDocument, positions: ReadonlyMap<string, Point>): WorkflowDocument {
  const moved = (node: DocumentNode): boolean => {
    const next = positions.get(node.id);
    const now = savedPosition(node.ui);
    return next !== undefined && (now === undefined || now.x !== next.x || now.y !== next.y);
  };
  if (!document.nodes.some(moved)) {
    return document;
  }
  const nodes = document.nodes.map((node) => {
    const next = positions.get(node.id);
    return next !== undefined && moved(node) ? { ...node, ui: { ...node.ui, position: { x: next.x, y: next.y } } } : node;
  });
  return { ...document, nodes };
}

/**
 * Duplicates nodes with new ids, with copies of the edges between them (none to the outside). The copies keep their
 * layout and move together to the nearest spot (from 24 units below and right of the originals) where they keep one
 * grid step from every block, so they never sit over their originals.
 * @param document - The document.
 * @param catalog - The block catalog (the height of a block depends on its ports).
 * @param ids - The nodes to copy.
 * @param labels - The title of each copy, by the id of its original (so a copy can be told from it); none keeps the label.
 * @returns The new document and the ids of the copies.
 */
export function duplicateNodes(
  document: WorkflowDocument,
  catalog: readonly BlockType[],
  ids: ReadonlySet<string>,
  labels: ReadonlyMap<string, string> = new Map(),
): { document: WorkflowDocument; ids: string[] } {
  const boxes = blockBoxes(document, catalog);
  const originals = [...boxes].flatMap(([id, box]) => (ids.has(id) ? [box] : []));
  if (originals.length === 0) {
    return { document, ids: [] };
  }
  const group = boundingBox(originals);
  const spot = nearestFree([...boxes.values()], { x: group.x + ADD_OFFSET, y: group.y + ADD_OFFSET }, { width: group.width, height: group.height });
  const shift = { x: spot.x - group.x, y: spot.y - group.y };
  const taken = new Set(document.nodes.map((node) => node.id));
  const copies = new Map<string, string>();
  const nodes = document.nodes
    .filter((node) => ids.has(node.id))
    .map((node): DocumentNode => {
      const id = freeId(taken, node.id);
      taken.add(id);
      copies.set(node.id, id);
      const position = boxes.get(node.id) ?? { x: 0, y: 0 };
      const label = labels.get(node.id);
      const ui = { ...structuredClone(node.ui), position: { x: position.x + shift.x, y: position.y + shift.y }, ...(label === undefined ? {} : { label }) };
      return { ...structuredClone(node), id, ui };
    });
  const edgeIds = new Set(document.edges.map((edge) => edge.id));
  const edges = document.edges.flatMap((edge): DocumentEdge[] => {
    const source = copies.get(edge.source.node);
    const target = copies.get(edge.target.node);
    if (source === undefined || target === undefined) {
      return [];
    }
    const id = freeId(edgeIds, `${edge.id}_copy`);
    edgeIds.add(id);
    return [{ id, source: { ...edge.source, node: source }, target: { ...edge.target, node: target } }];
  });
  return { document: { ...document, nodes: [...document.nodes, ...nodes], edges: [...document.edges, ...edges] }, ids: [...copies.values()] };
}

/**
 * Lists the ports of other blocks a port can connect to (screen spec §4.2): the opposite side of every other block,
 * blocks in run order, each with its check.
 * @param document - The document.
 * @param blocks - The catalog by reference.
 * @param from - The port the user starts from.
 * @param side - Its side.
 * @returns The options, compatible or not.
 */
export function connectOptions(document: WorkflowDocument, blocks: ReadonlyMap<string, BlockType>, from: Endpoint, side: "input" | "output"): ConnectOption[] {
  const byId = new Map(document.nodes.map((node) => [node.id, node] as const));
  return topologicalOrder(document.nodes, document.edges)
    .filter((id) => id !== from.node)
    .flatMap((id) => {
      const block = blocks.get(byId.get(id)?.block ?? "");
      const ports = (side === "output" ? block?.inputs : block?.outputs) ?? [];
      return ports.map((port): ConnectOption => {
        const endpoint = { node: id, port: port.name };
        const check = side === "output" ? checkConnection(document, blocks, from, endpoint) : checkConnection(document, blocks, endpoint, from);
        return { endpoint, kind: port.kind, check };
      });
    });
}

/**
 * Adds a block after another (screen spec §4.1, pattern from Node-RED): to its right, connected automatically when
 * exactly one free compatible pair of ports exists between them.
 * @param document - The document.
 * @param catalog - The block catalog.
 * @param block - The block to add.
 * @param after - The node it follows.
 * @returns The new document, the new node and whether it was connected.
 */
export function addAfter(
  document: WorkflowDocument,
  catalog: readonly BlockType[],
  block: BlockType,
  after: string,
): { document: WorkflowDocument; id: string; connected: boolean } {
  const previous = document.nodes.find((node) => node.id === after);
  const position = savedPosition(previous?.ui ?? {}) ?? { x: 0, y: 0 };
  const added = addNode(document, catalog, block, { x: position.x + NODE_WIDTH + AFTER_GAP, y: position.y });
  const pairs = candidatePairs(added.document, indexByRef(catalog), after, added.id);
  if (pairs.length !== 1) {
    return { ...added, connected: false };
  }
  const [source, target] = pairs[0] as [Endpoint, Endpoint];
  return { document: connect(added.document, source, target), id: added.id, connected: true };
}

/**
 * Lists the free compatible (output, input) pairs from one node to another.
 * @param document - The document.
 * @param blocks - The catalog by reference.
 * @param from - The upstream node.
 * @param to - The downstream node.
 * @returns The pairs.
 */
function candidatePairs(document: WorkflowDocument, blocks: ReadonlyMap<string, BlockType>, from: string, to: string): [Endpoint, Endpoint][] {
  const fromBlock = blocks.get(document.nodes.find((node) => node.id === from)?.block ?? "");
  const toBlock = blocks.get(document.nodes.find((node) => node.id === to)?.block ?? "");
  return (fromBlock?.outputs ?? []).flatMap((output) =>
    (toBlock?.inputs ?? []).flatMap((input): [Endpoint, Endpoint][] => {
      const pair: [Endpoint, Endpoint] = [{ node: from, port: output.name }, { node: to, port: input.name }];
      const check = checkConnection(document, blocks, ...pair);
      return check.ok && check.replaces === undefined ? [pair] : [];
    }),
  );
}

/**
 * Tidy up (screen spec §4.6) a workflow: the layered layout of `graph/tidyLayout` applied to a selection or to
 * everything.
 * @param document - The document.
 * @param catalog - The block catalog (node heights depend on their ports).
 * @param only - The nodes to lay out; all of them when empty or absent. A selection keeps its top-left corner.
 * @returns The new document; the same one when nothing moved.
 */
export function tidyLayout(document: WorkflowDocument, catalog: readonly BlockType[], only?: ReadonlySet<string>): WorkflowDocument {
  const everything = only === undefined || only.size === 0;
  const views = buildGraph(document, catalog).nodes.filter((view) => everything || only.has(view.id));
  if (views.length === 0) {
    return document;
  }
  const origin = everything ? { x: 0, y: 0 } : corner(views.map((view) => savedPosition(document.nodes.find((node) => node.id === view.id)?.ui ?? {}) ?? view));
  const boxes = views.map((view) => ({ id: view.id, width: NODE_WIDTH, height: nodeHeight(view) }));
  const links = document.edges.map((edge) => ({ source: edge.source.node, target: edge.target.node }));
  return moveNodes(document, tidyPositions(boxes, links, origin));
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
