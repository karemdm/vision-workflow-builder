/**
 * Pure edits of a canvas document (screen spec §7.1, §7.2): add, add after, link, remove, move, duplicate and Tidy
 * up. Each takes a document and returns a new one (the same one when nothing changed), never changing its input, so
 * the undo history can keep every state. Adapted from `inference-graph/graphEdit.ts`.
 */
import { ADD_OFFSET, nearestFree, type Box } from "../graph/placement";
import { LAYER_GAP, corner, tidyPositions } from "../graph/tidyLayout";
import type { GraphEndpoint, Point } from "../graph/types";
import type { PipelineBlockType, PipelineDocument, PipelineEdge, PipelineNode } from "../pipeline/pipelineApi";
import { linkPairs, portOf } from "./canvasConnect";
import { NODE_WIDTH, buildCanvasGraph, findBlock, nodeHeight, savedPosition } from "./canvasGraph";

/** An empty canvas document (schema version 1). */
export const EMPTY_DOCUMENT: PipelineDocument = { schema_version: 1, nodes: [], edges: [] };

/** What an add did: the new document, the new node, where it went and whether it was linked. */
export interface Added {
  document: PipelineDocument;
  id: string;
  position: Point;
  linked: boolean;
}

/**
 * The pinned reference of a catalogue block.
 * @param block - The block.
 * @returns `type@version`.
 */
export function blockRef(block: PipelineBlockType): string {
  return `${block.type}@${block.version}`;
}

/**
 * Makes an id that no element has yet: `base_1`, `base_2`...
 * @param base - The start of the id.
 * @param taken - The ids in use.
 * @returns The first free id.
 */
export function uniqueId(base: string, taken: ReadonlySet<string>): string {
  let number = 1;
  for (; taken.has(`${base}_${number}`); number += 1);
  return `${base}_${number}`;
}

/**
 * The box a node takes on the canvas.
 * @param node - The node.
 * @param catalogue - The block catalogue (its ports give the height).
 * @returns The box; a node without a position sits at the origin.
 */
function boxOf(node: PipelineNode, catalogue: readonly PipelineBlockType[]): Box {
  const block = findBlock(catalogue, node.block);
  const position = savedPosition(node.ui) ?? { x: 0, y: 0 };
  return { ...position, width: NODE_WIDTH, height: nodeHeight(block?.ports.inputs.length ?? 0, block?.ports.outputs.length ?? 0) };
}

/**
 * Gives a node a position.
 * @param node - The node.
 * @param point - Its new position.
 * @returns The node with `ui.position` set.
 */
function placed(node: PipelineNode, point: Point): PipelineNode {
  return { ...node, ui: { ...node.ui, position: { x: point.x, y: point.y } } };
}

/**
 * Writes a position into every node that has none, from the layout the read-only canvas draws, so the editor opens
 * on what was shown.
 * @param document - The saved document.
 * @param catalogue - The block catalogue.
 * @returns The document with every position; the same one when every node had one.
 */
export function withPositions(document: PipelineDocument, catalogue: readonly PipelineBlockType[]): PipelineDocument {
  if (document.nodes.every((node) => savedPosition(node.ui) !== undefined)) {
    return document;
  }
  const drawn = new Map(buildCanvasGraph(document, catalogue).model.nodes.map((node) => [node.id, node.position]));
  return { ...document, nodes: document.nodes.map((node) => (savedPosition(node.ui) === undefined ? placed(node, drawn.get(node.id) ?? { x: 0, y: 0 }) : node)) };
}

/**
 * Adds a node of a block at the nearest free spot of a point (24 units clear of every other block), without params:
 * a missing param stops a run, not a save (13 §7.2).
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param block - The block to add.
 * @param point - The wished top-left corner.
 * @returns The new document, the new node id and its position.
 */
export function addNode(document: PipelineDocument, catalogue: readonly PipelineBlockType[], block: PipelineBlockType, point: Point): Added {
  const size = { width: NODE_WIDTH, height: nodeHeight(block.ports.inputs.length, block.ports.outputs.length) };
  const position = nearestFree(document.nodes.map((node) => boxOf(node, catalogue)), point, size);
  const id = uniqueId(block.type, new Set(document.nodes.map((node) => node.id)));
  const node: PipelineNode = { id, block: blockRef(block), title: null, params: {}, ui: { position } };
  return { document: { ...document, nodes: [...document.nodes, node] }, id, position, linked: false };
}

/**
 * Links an output to an input. An input that takes one link drops its current one; the caller checks the link first
 * (`checkLink`), as the editor does.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param source - The output end.
 * @param target - The input end.
 * @returns The new document.
 */
export function link(document: PipelineDocument, catalogue: readonly PipelineBlockType[], source: GraphEndpoint, target: GraphEndpoint): PipelineDocument {
  const single = portOf(document, catalogue, target, "input")?.many !== true;
  const kept = single ? document.edges.filter((edge) => edge.target.node !== target.node || edge.target.port !== target.port) : document.edges;
  const id = uniqueId("e", new Set(document.edges.map((edge) => edge.id)));
  const edge: PipelineEdge = { id, source: { ...source }, target: { ...target }, binding: null };
  return { ...document, edges: [...kept, edge] };
}

/**
 * Adds a block to the right of another one and links them when exactly one output–input pair fits (screen spec §7.2:
 * a Next chip, Add after). One block, never a chain.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param block - The block to add.
 * @param after - The node it follows.
 * @returns The new document, the new node, its position and whether it was linked.
 */
export function addAfter(document: PipelineDocument, catalogue: readonly PipelineBlockType[], block: PipelineBlockType, after: string): Added {
  const previous = document.nodes.find((node) => node.id === after);
  const box = previous === undefined ? undefined : boxOf(previous, catalogue);
  const added = addNode(document, catalogue, block, box === undefined ? { x: 0, y: 0 } : { x: box.x + box.width + LAYER_GAP, y: box.y });
  const pairs = previous === undefined ? [] : linkPairs(added.document, catalogue, after, added.id);
  const [pair] = pairs;
  if (pairs.length !== 1 || pair === undefined) {
    return added;
  }
  return { ...added, document: link(added.document, catalogue, ...pair), linked: true };
}

/**
 * Removes nodes with their links, and links.
 * @param document - The document.
 * @param nodes - The node ids.
 * @param edges - The link ids.
 * @returns The new document; the same one when nothing was removed.
 */
export function removeElements(document: PipelineDocument, nodes: ReadonlySet<string>, edges: ReadonlySet<string>): PipelineDocument {
  const keptNodes = document.nodes.filter((node) => !nodes.has(node.id));
  const keptEdges = document.edges.filter((edge) => !edges.has(edge.id) && !nodes.has(edge.source.node) && !nodes.has(edge.target.node));
  return keptNodes.length === document.nodes.length && keptEdges.length === document.edges.length ? document : { ...document, nodes: keptNodes, edges: keptEdges };
}

/**
 * Moves nodes. Moving writes `ui.position` only.
 * @param document - The document.
 * @param positions - The new position of each moved node.
 * @returns The new document; the same one when no node of the document moved.
 */
export function moveNodes(document: PipelineDocument, positions: ReadonlyMap<string, Point>): PipelineDocument {
  if (!document.nodes.some((node) => positions.has(node.id))) {
    return document;
  }
  return { ...document, nodes: document.nodes.map((node) => (positions.has(node.id) ? placed(node, positions.get(node.id) ?? { x: 0, y: 0 }) : node)) };
}

/**
 * Duplicates nodes with their params, each at the nearest free spot below and right of its original. The copies get
 * no title, so they are numbered after their block ("Import 2", issue 164), and no link.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param ids - The nodes to copy.
 * @returns The new document and the ids of the copies.
 */
export function duplicateNodes(document: PipelineDocument, catalogue: readonly PipelineBlockType[], ids: ReadonlySet<string>): { document: PipelineDocument; ids: string[] } {
  let current = document;
  const copies: string[] = [];
  for (const node of document.nodes.filter((candidate) => ids.has(candidate.id))) {
    const block = findBlock(catalogue, node.block);
    if (block !== undefined) {
      const box = boxOf(node, catalogue);
      const added = addNode(current, catalogue, block, { x: box.x + ADD_OFFSET, y: box.y + ADD_OFFSET });
      const copy = { ...node, id: added.id, title: null, params: structuredClone(node.params), ui: { ...node.ui, position: added.position } };
      current = { ...added.document, nodes: added.document.nodes.map((candidate) => (candidate.id === added.id ? copy : candidate)) };
      copies.push(added.id);
    }
  }
  return { document: current, ids: copies };
}

/**
 * Tidy up (editor spec §4.6): the layered left-to-right layout of every node, from the top-left corner of the
 * blocks.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @returns The new document.
 */
export function tidyDocument(document: PipelineDocument, catalogue: readonly PipelineBlockType[]): PipelineDocument {
  if (document.nodes.length === 0) {
    return document;
  }
  const boxes = document.nodes.map((node) => ({ id: node.id, ...boxOf(node, catalogue) }));
  const links = document.edges.map((edge) => ({ source: edge.source.node, target: edge.target.node }));
  return moveNodes(document, tidyPositions(boxes, links, corner(boxes)));
}
