import golden from "../../../tests/fixtures/pipeline_document.json";
import { nearestFree } from "../../src/graph/placement";
import type { GraphAdapter, GraphEdit, GraphModel, Point } from "../../src/graph/types";
import pipelineBlocks from "../fixtures/pipeline-blocks.json";
import { describeGraphAdapter } from "../helpers/graphAdapterContract";

/**
 * The graph types must fit project pipeline documents as well as inference workflows: a minimal pipeline adapter over
 * the golden pipeline document (shared with the backend) and the pipeline block catalogue passes the same contract as
 * `workflowAdapter`.
 */

/** A pipeline node (13-slice1-contracts §8.1). */
interface PipelineNode {
  id: string;
  block: string;
  title: string | null;
  params: Record<string, unknown>;
  ui: { position?: Point };
}

/** A pipeline edge; a bound model link is drawn dashed. */
interface PipelineEdge {
  id: string;
  source: { node: string; port: string };
  target: { node: string; port: string };
  binding: unknown;
}

/** A pipeline document. */
interface PipelineDocument {
  schema_version: number;
  nodes: PipelineNode[];
  edges: PipelineEdge[];
}

/** The ports of each pipeline block, by `type@version`. */
const PORTS = new Map(pipelineBlocks.map((block) => [`${block.type}@${block.version}`, block.ports]));

/** The size of a pipeline node box, for the free-spot search. */
const BOX = { width: 240, height: 96 };

/** Draws a pipeline document. */
function pipelineGraph(doc: PipelineDocument): GraphModel {
  return {
    nodes: doc.nodes.map((node) => ({
      id: node.id,
      type: node.block,
      title: node.title ?? "",
      position: node.ui.position ?? { x: 0, y: 0 },
      inputs: PORTS.get(node.block)?.inputs ?? [],
      outputs: PORTS.get(node.block)?.outputs ?? [],
    })),
    edges: doc.edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target, dashed: edge.binding !== null })),
  };
}

/** Adds a pipeline node at a free spot near a point. */
function newPipelineNode(type: string, position: Point, doc: PipelineDocument): PipelineDocument {
  if (!PORTS.has(type)) {
    return doc;
  }
  const taken = doc.nodes.map((node) => ({ ...(node.ui.position ?? { x: 0, y: 0 }), ...BOX }));
  const node = { id: `n${doc.nodes.length + 1}`, block: type, title: null, params: {}, ui: { position: nearestFree(taken, position, BOX) } };
  return { ...doc, nodes: [...doc.nodes, node] };
}

/** Applies one edit to a pipeline document. */
function applyPipelineEdit(doc: PipelineDocument, edit: GraphEdit): PipelineDocument {
  switch (edit.op) {
    case "add":
      return newPipelineNode(edit.type, edit.position, doc);
    case "remove": {
      const nodes = doc.nodes.filter((node) => !edit.nodes.has(node.id));
      const kept = new Set(nodes.map((node) => node.id));
      return { ...doc, nodes, edges: doc.edges.filter((edge) => !edit.edges.has(edge.id) && kept.has(edge.source.node) && kept.has(edge.target.node)) };
    }
    case "connect":
      return { ...doc, edges: [...doc.edges, { id: `e${doc.edges.length + 1}`, source: edit.source, target: edit.target, binding: null }] };
    case "move":
      return { ...doc, nodes: doc.nodes.map((node) => ({ ...node, ui: { ...node.ui, position: edit.positions.get(node.id) ?? node.ui.position } })) };
    case "rename":
      return { ...doc, nodes: doc.nodes.map((node) => (node.id === edit.node ? { ...node, title: edit.title } : node)) };
  }
}

/** A minimal pipeline adapter, enough to prove the contract's shape. */
const pipelineAdapter: GraphAdapter<PipelineDocument> = {
  toGraph: pipelineGraph,
  applyEdit: applyPipelineEdit,
  kindsConnect: (out, input) => out.kind === input.kind,
  newNode: newPipelineNode,
};

describeGraphAdapter("pipeline documents (golden fixture)", () => ({
  adapter: pipelineAdapter,
  document: structuredClone(golden),
  newType: "predict@1",
  connection: { source: { node: "import_1", port: "items" }, target: { node: "predict_1", port: "items" } },
}));
