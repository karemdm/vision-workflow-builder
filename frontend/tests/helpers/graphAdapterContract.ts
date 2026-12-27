import { describe, expect, it } from "vitest";
import type { GraphAdapter, GraphEndpoint, GraphModel } from "../../src/graph/types";

/** What the shared adapter contract runs on: an adapter, a document with nodes and edges, and the edits to try. */
export interface AdapterCase<TDoc> {
  adapter: GraphAdapter<TDoc>;
  /** A document with at least two nodes and one edge. */
  document: TDoc;
  /** A block type the adapter's catalogue knows. */
  newType: string;
  /** A compatible output and input of two nodes of the document. */
  connection: { source: GraphEndpoint; target: GraphEndpoint };
}

/** Finds a node of a graph, failing the test when it is missing. */
function nodeOf(graph: GraphModel, id: string) {
  const found = graph.nodes.find((node) => node.id === id);
  expect(found, `node ${id}`).toBeDefined();
  return found as NonNullable<typeof found>;
}

/** The checks of `toGraph` and `kindsConnect`. */
function describeShape<TDoc>(make: () => AdapterCase<TDoc>): void {
  it("draws every edge between ports of its nodes, on the right sides", () => {
    const { adapter, document } = make();
    const graph = adapter.toGraph(document);
    expect(new Set(graph.nodes.map((node) => node.id)).size).toBe(graph.nodes.length);
    expect(graph.edges.length).toBeGreaterThan(0);
    for (const edge of graph.edges) {
      expect(nodeOf(graph, edge.source.node).outputs.map((port) => port.name)).toContain(edge.source.port);
      expect(nodeOf(graph, edge.target.node).inputs.map((port) => port.name)).toContain(edge.target.port);
    }
  });

  it("lets the ports of every saved edge connect", () => {
    const { adapter, document } = make();
    const graph = adapter.toGraph(document);
    for (const edge of graph.edges) {
      const out = nodeOf(graph, edge.source.node).outputs.find((port) => port.name === edge.source.port);
      const input = nodeOf(graph, edge.target.node).inputs.find((port) => port.name === edge.target.port);
      expect(out !== undefined && input !== undefined && adapter.kindsConnect(out, input)).toBe(true);
    }
  });
}

/** The checks of `applyEdit` and `newNode`. */
function describeEdits<TDoc>(make: () => AdapterCase<TDoc>): void {
  it("moves and renames a node without changing the document it got", () => {
    const { adapter, document } = make();
    const before = JSON.stringify(document);
    const id = adapter.toGraph(document).nodes[0]?.id ?? "";
    const moved = adapter.applyEdit(document, { op: "move", positions: new Map([[id, { x: 16, y: 24 }]]) });
    const renamed = adapter.applyEdit(moved, { op: "rename", node: id, title: "Renamed" });
    expect(nodeOf(adapter.toGraph(renamed), id)).toMatchObject({ position: { x: 16, y: 24 }, title: "Renamed" });
    expect(JSON.stringify(document)).toBe(before);
  });

  it("removes a node with its edges", () => {
    const { adapter, document } = make();
    const id = adapter.toGraph(document).edges[0]?.source.node ?? "";
    const graph = adapter.toGraph(adapter.applyEdit(document, { op: "remove", nodes: new Set([id]), edges: new Set() }));
    expect(graph.nodes.map((node) => node.id)).not.toContain(id);
    expect(graph.edges.filter((edge) => edge.source.node === id || edge.target.node === id)).toEqual([]);
  });

  it("connects an output to an input", () => {
    const { adapter, document, connection } = make();
    const edges = new Set(adapter.toGraph(document).edges.map((edge) => edge.id));
    const bare = adapter.applyEdit(document, { op: "remove", nodes: new Set(), edges });
    const graph = adapter.toGraph(adapter.applyEdit(bare, { op: "connect", ...connection }));
    expect(graph.edges.map(({ source, target }) => ({ source, target }))).toEqual([connection]);
  });

  it("adds a node of a known type, by newNode or by the add edit, and nothing for an unknown type", () => {
    const { adapter, document, newType } = make();
    const ofType = (graph: GraphModel): number => graph.nodes.filter((node) => node.type === newType).length;
    const before = adapter.toGraph(document);
    const added = adapter.toGraph(adapter.newNode(newType, { x: 0, y: 0 }, document));
    expect([added.nodes.length, ofType(added)]).toEqual([before.nodes.length + 1, ofType(before) + 1]);
    expect(adapter.toGraph(adapter.applyEdit(document, { op: "add", type: newType, position: { x: 0, y: 0 } }))).toEqual(added);
    expect(adapter.newNode("no_such_block@1", { x: 0, y: 0 }, document)).toBe(document);
  });
}

/**
 * Registers the shared contract of a graph adapter (13-slice1-contracts §8.2), so every document kind proves the same
 * behaviour.
 * @param name - The document kind, for the test names.
 * @param make - Builds the case for each test.
 */
export function describeGraphAdapter<TDoc>(name: string, make: () => AdapterCase<TDoc>): void {
  describe(`GraphAdapter contract: ${name}`, () => {
    describeShape(make);
    describeEdits(make);
  });
}
