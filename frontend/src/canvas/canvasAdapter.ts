/**
 * The graph adapter of the project canvas (13-slice1-contracts §8.2): it maps a canvas document onto the shared graph
 * model of `graph/` and makes the shared edits with the pure edits of `canvasEdit`. The workflow editor has its own
 * (`inference-graph/workflowAdapter.ts`), whose shape this follows.
 */
import type { GraphAdapter, GraphEdit, Point } from "../graph/types";
import type { PipelineBlockType, PipelineDocument } from "../pipeline/pipelineApi";
import { addNode, link, moveNodes, removeElements } from "./canvasEdit";
import { buildCanvasGraph, findBlock } from "./canvasGraph";

/**
 * Adds a node of a block at the nearest free spot of a point.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param type - The pinned reference of the block.
 * @param position - The wished spot.
 * @returns The new document; the same one for a block the catalogue does not have.
 */
function newCanvasNode(document: PipelineDocument, catalogue: readonly PipelineBlockType[], type: string, position: Point): PipelineDocument {
  const block = findBlock(catalogue, type);
  return block === undefined ? document : addNode(document, catalogue, block, position).document;
}

/**
 * Renames a node; an empty title gives it back its numbered default ("Import 2").
 * @param document - The document.
 * @param node - The node id.
 * @param title - The new title.
 * @returns The new document; the same one when the title did not change.
 */
function renameNode(document: PipelineDocument, node: string, title: string): PipelineDocument {
  const next = title.trim() === "" ? null : title.trim();
  const found = document.nodes.find((candidate) => candidate.id === node);
  if (found === undefined || found.title === next) {
    return document;
  }
  return { ...document, nodes: document.nodes.map((candidate) => (candidate.id === node ? { ...candidate, title: next } : candidate)) };
}

/**
 * Applies one shared edit to a canvas document.
 * @param document - The document.
 * @param catalogue - The block catalogue.
 * @param edit - The edit.
 * @returns The new document; the same one when nothing changed.
 */
function applyCanvasEdit(document: PipelineDocument, catalogue: readonly PipelineBlockType[], edit: GraphEdit): PipelineDocument {
  switch (edit.op) {
    case "add":
      return newCanvasNode(document, catalogue, edit.type, edit.position);
    case "remove":
      return removeElements(document, edit.nodes, edit.edges);
    case "connect":
      return link(document, catalogue, edit.source, edit.target);
    case "move":
      return moveNodes(document, edit.positions);
    case "rename":
      return renameNode(document, edit.node, edit.title);
  }
}

/**
 * Makes the graph adapter of canvas documents for a block catalogue.
 * @param catalogue - The block catalogue the adapter resolves blocks and ports with.
 * @returns The adapter.
 */
export function canvasAdapter(catalogue: readonly PipelineBlockType[]): GraphAdapter<PipelineDocument> {
  return {
    toGraph: (document) => buildCanvasGraph(document, catalogue).model,
    applyEdit: (document, edit) => applyCanvasEdit(document, catalogue, edit),
    kindsConnect: (out, input) => out.kind === input.kind,
    newNode: (type, position, document) => newCanvasNode(document, catalogue, type, position),
  };
}
