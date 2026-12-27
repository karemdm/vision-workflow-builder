import type { GraphAdapter, GraphEdit, GraphModel, GraphPort, Point } from "../graph/types";
import { indexByRef, latestVersions } from "./blockCatalog";
import { addNode, connect, kindsConnect, moveNodes, removeElements } from "./graphEdit";
import { buildGraph, type GraphView, type PortView } from "./graphModel";
import { renameNode } from "./inspector/paramEdits";
import type { BlockType, WorkflowDocument } from "./workflowApi";

/**
 * The graph adapter of the inference workflow editor (13-slice1-contracts §8.2): it maps a workflow document onto the
 * shared graph model of `graph/` and makes the shared edits with the pure edits of `graphEdit`.
 */

/**
 * Turns a drawn port into a graph port: an input takes one connection (a new one replaces it), an output feeds many.
 * @param port - The port of the workflow graph.
 * @param side - Its side.
 * @returns The graph port; a port the catalogue does not declare is not required.
 */
function graphPort(port: PortView, side: "input" | "output"): GraphPort {
  return { name: port.name, kind: port.kind, many: side === "output", required: port.required === true };
}

/**
 * Finds a catalogue block by its pinned reference (`nms@1`), or by its type name at its newest version (`nms`).
 * @param catalog - The block catalog.
 * @param type - The reference or the type name.
 * @returns The block, or undefined when the catalogue has none.
 */
function findBlock(catalog: readonly BlockType[], type: string): BlockType | undefined {
  const byRef = indexByRef(catalog);
  return byRef.get(type) ?? byRef.get(`${type}@${latestVersions(catalog).get(type) ?? 0}`);
}

/**
 * Turns the drawn graph of a workflow into the shared graph model: nodes in run order with their catalogue ports,
 * edges in run order.
 * @param view - The workflow graph.
 * @returns The graph model; workflow edges are never dashed.
 */
export function graphModelOf(view: GraphView): GraphModel {
  return {
    nodes: view.nodes.map((node) => ({
      id: node.id,
      type: node.ref,
      title: node.label ?? "",
      position: { x: node.x, y: node.y },
      inputs: node.inputs.map((port) => graphPort(port, "input")),
      outputs: node.outputs.map((port) => graphPort(port, "output")),
    })),
    edges: view.edges.map((edge) => ({ id: edge.id, source: { ...edge.source }, target: { ...edge.target }, dashed: false })),
  };
}

/**
 * Builds the drawable graph of a workflow document.
 * @param document - The document.
 * @param catalog - The block catalog.
 * @returns The graph model.
 */
function workflowGraph(document: WorkflowDocument, catalog: readonly BlockType[]): GraphModel {
  return graphModelOf(buildGraph(document, catalog));
}

/**
 * Applies one shared edit to a workflow document. A connection replaces the input's current one; the caller checks it
 * first (`checkConnection`), as the editor does.
 * @param document - The document.
 * @param catalog - The block catalog.
 * @param edit - The edit.
 * @returns The new document; the same one when nothing changed.
 */
function applyWorkflowEdit(document: WorkflowDocument, catalog: readonly BlockType[], edit: GraphEdit): WorkflowDocument {
  switch (edit.op) {
    case "add":
      return newWorkflowNode(document, catalog, edit.type, edit.position);
    case "remove":
      return removeElements(document, edit.nodes, edit.edges);
    case "connect":
      return connect(document, edit.source, edit.target);
    case "move":
      return moveNodes(document, edit.positions);
    case "rename":
      return renameNode(document, edit.node, edit.title);
  }
}

/**
 * Adds a node of a block type at the nearest free spot of a point.
 * @param document - The document.
 * @param catalog - The block catalog.
 * @param type - The pinned reference or the type name of the block.
 * @param position - The wished spot.
 * @returns The new document; the same one for a type the catalogue does not have.
 */
function newWorkflowNode(document: WorkflowDocument, catalog: readonly BlockType[], type: string, position: Point): WorkflowDocument {
  const block = findBlock(catalog, type);
  return block === undefined ? document : addNode(document, catalog, block, position).document;
}

/**
 * Makes the graph adapter of workflow documents for a block catalogue.
 * @param catalog - The block catalog the adapter resolves blocks and ports with.
 * @returns The adapter.
 */
export function workflowAdapter(catalog: readonly BlockType[]): GraphAdapter<WorkflowDocument> {
  return {
    toGraph: (document) => workflowGraph(document, catalog),
    applyEdit: (document, edit) => applyWorkflowEdit(document, catalog, edit),
    kindsConnect: (out, input) => kindsConnect(out.kind, input.kind),
    newNode: (type, position, document) => newWorkflowNode(document, catalog, type, position),
  };
}
