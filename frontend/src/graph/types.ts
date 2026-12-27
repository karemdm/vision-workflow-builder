/**
 * Shared graph types (13-slice1-contracts §8.2): the drawable model of a document of blocks and connections, the
 * edits a graph editor makes, and the adapter that maps one kind of document (an inference workflow, a project
 * pipeline) onto them. Pure: no React, no domain module.
 */

/** A point on the canvas, in canvas units. */
export interface Point {
  x: number;
  y: number;
}

/** A port of a node. */
export interface GraphPort {
  name: string;
  /** Payload kind, such as `detections` or `items`; `unknown` when the catalogue does not declare the port. */
  kind: string;
  /** Whether the port takes more than one connection. */
  many: boolean;
  /** Whether the port must be connected. */
  required: boolean;
}

/** A node ready to draw. */
export interface GraphNode {
  id: string;
  /** Pinned block reference, such as `nms@1`. */
  type: string;
  /** The user's name for the node; empty when it has none, and the view names it after its block. */
  title: string;
  position: Point;
  inputs: GraphPort[];
  outputs: GraphPort[];
}

/** One end of a connection: a node and one of its ports. */
export interface GraphEndpoint {
  node: string;
  port: string;
}

/** A connection from an output to an input. */
export interface GraphEdge {
  id: string;
  source: GraphEndpoint;
  target: GraphEndpoint;
  /** Drawn dashed (a model link bound to the current version of a block). */
  dashed: boolean;
}

/** The drawable graph of a document. */
export interface GraphModel {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** One edit of a graph: add, remove, connect, move or rename. */
export type GraphEdit =
  | { op: "add"; type: string; position: Point }
  | { op: "remove"; nodes: ReadonlySet<string>; edges: ReadonlySet<string> }
  | { op: "connect"; source: GraphEndpoint; target: GraphEndpoint }
  | { op: "move"; positions: ReadonlyMap<string, Point> }
  | { op: "rename"; node: string; title: string };

/**
 * Maps one kind of document onto the graph model and back. Every method is pure: it never changes the document it
 * gets and returns a new one (or the same one when nothing changed), so an undo history can keep every state.
 */
export interface GraphAdapter<TDoc> {
  /** Builds the drawable graph; the adapter resolves the block catalogue. */
  toGraph(doc: TDoc): GraphModel;
  /** Applies one edit. */
  applyEdit(doc: TDoc, edit: GraphEdit): TDoc;
  /** Tells whether an output may feed an input. */
  kindsConnect(out: GraphPort, input: GraphPort): boolean;
  /** Adds a node of a block type near a point (moved to a free spot); an unknown type changes nothing. */
  newNode(type: string, position: Point, doc: TDoc): TDoc;
}

/** Side of a port on its node. */
export type PortSide = "input" | "output";

/** Family of a port kind, which gives its glyph a shape and a colour (screen spec §5). */
export type PortFamily = "pixels" | "regions" | "labels" | "values" | "report" | "unknown";

/** The selected nodes and connections of a graph editor. */
export interface Selection {
  nodes: ReadonlySet<string>;
  edges: ReadonlySet<string>;
}

/** Nothing selected. */
export const NO_SELECTION: Selection = { nodes: new Set(), edges: new Set() };
