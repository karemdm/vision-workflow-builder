import { describe, expect, it } from "vitest";
import { LAYER_GAP, ROW_GAP } from "../../src/graph/tidyLayout";
import {
  NODE_WIDTH,
  UNKNOWN_KIND,
  blockBoxes,
  buildGraph,
  freeSpot,
  layersOf,
  nodeHeight,
  savedPosition,
  splitRef,
  topologicalOrder,
} from "../../src/inference-graph/graphModel";
import { CATALOG, CHAIN, block, edge, node, workflowDocument } from "../helpers/workflow";

describe("splitRef", () => {
  it.each([
    ["nms@1", "nms", 1],
    ["a@b@12", "a@b", 12],
    ["nms", "nms", 0],
    ["nms@x", "nms@x", 0],
  ])("splits %s", (ref, type, version) => {
    expect(splitRef(ref)).toEqual({ type, version });
  });
});

describe("topologicalOrder", () => {
  it.each([
    ["sources first", [node("c"), node("b"), node("a")], [edge("a", "b"), edge("b", "c")], ["a", "b", "c"]],
    ["saved order on ties", [node("x"), node("y"), node("z")], [edge("y", "z")], ["x", "y", "z"]],
    ["a cycle after the rest", [node("p"), node("q"), node("r")], [edge("p", "q"), edge("q", "p")], ["r", "p", "q"]],
    ["edges to missing nodes ignored", [node("a")], [edge("ghost", "a"), edge("a", "ghost")], ["a"]],
  ])("puts %s", (_name, nodes, edges, order) => {
    expect(topologicalOrder(nodes, edges)).toEqual(order);
  });
});

describe("layersOf", () => {
  it("puts each node one layer after its deepest source", () => {
    const layers = layersOf([node("a"), node("b"), node("c")], [edge("a", "b"), edge("b", "c"), edge("a", "c")]);
    expect(Object.fromEntries(layers)).toEqual({ a: 0, b: 1, c: 2 });
  });

  it("stops climbing a cycle after as many rounds as there are nodes", () => {
    const layers = layersOf([node("p"), node("q")], [edge("p", "q"), edge("q", "p")]);
    expect(Object.fromEntries(layers)).toEqual({ p: 4, q: 3 });
  });
});

describe("savedPosition", () => {
  it.each([
    [{ position: { x: 10, y: 20 } }, { x: 10, y: 20 }],
    [{ x: 1, y: 2 }, { x: 1, y: 2 }],
    [{ position: { x: "1", y: 2 } }, undefined],
    [{ x: Number.NaN, y: 2 }, undefined],
    [{ position: null }, undefined],
    [{}, undefined],
  ])("reads %j", (ui, position) => {
    expect(savedPosition(ui)).toEqual(position);
  });
});

describe("nodeHeight", () => {
  it("grows with the port rows and the classes line", () => {
    const port = { name: "p", kind: "image", required: true, links: [] };
    const plain = nodeHeight({ inputs: [port, port], outputs: [port], classSet: null });
    expect(nodeHeight({ inputs: [port, port], outputs: [port], classSet: [] }) - plain).toBe(20);
    expect(plain - nodeHeight({ inputs: [port], outputs: [], classSet: null })).toBe(28);
  });
});

describe("buildGraph", () => {
  it("orders the nodes, links their ports and lays out a column per layer", () => {
    const graph = buildGraph(CHAIN, CATALOG);
    expect(graph.nodes.map((view) => [view.id, view.x])).toEqual([
      ["f", 0],
      ["s", NODE_WIDTH + LAYER_GAP],
      ["n", 2 * (NODE_WIDTH + LAYER_GAP)],
    ]);
    const middle = graph.nodes[1];
    expect(middle?.inputs.map((port) => [port.name, port.links])).toEqual([
      ["detections", [{ node: "f", port: "detections" }]],
      ["when", []],
    ]);
    expect(middle?.outputs[0]?.links).toEqual([{ node: "n", port: "detections" }]);
    expect(graph.nodes[0]?.classSet).toEqual(["car", "truck", "bus"]);
  });

  it("stacks nodes of one layer and keeps saved positions", () => {
    const document = workflowDocument([node("a"), node("b"), node("c", "nms@1", { ui: { position: { x: 5, y: 6 } } })]);
    const graph = buildGraph(document, CATALOG);
    const first = graph.nodes[0];
    expect(graph.nodes.map((view) => [view.x, view.y])).toEqual([
      [0, 0],
      [0, first === undefined ? 0 : nodeHeight(first) + ROW_GAP],
      [5, 6],
    ]);
  });

  it("draws an unknown block with the ports its edges use, and drops edges to missing nodes", () => {
    const document = workflowDocument([node("a", "slice@1"), node("b", "nms@1")], [edge("a", "b", "tiles"), edge("b", "ghost")]);
    const graph = buildGraph(document, CATALOG);
    const unknown = graph.nodes[0];
    expect(unknown?.block).toBeUndefined();
    expect(unknown?.outputs).toEqual([{ name: "tiles", kind: UNKNOWN_KIND, required: null, links: [{ node: "b", port: "detections" }] }]);
    expect(graph.edges.map((entry) => entry.id)).toEqual(["a-b"]);
  });

  it.each([
    [{ label: "  Cars only " }, "  Cars only "],
    [{ label: "   " }, undefined],
    [{ label: 3 }, undefined],
  ])("reads the label of %j", (ui, label) => {
    expect(buildGraph(workflowDocument([node("a", "nms@1", { ui })]), CATALOG).nodes[0]?.label).toBe(label);
  });

  it.each([
    ["nms@1", 2],
    ["nms@2", undefined],
    ["tracker@1", undefined],
  ])("tells %s about a newer version: %s", (ref, newer) => {
    const catalog = [...CATALOG, block({ type: "nms", version: 2 })];
    expect(buildGraph(workflowDocument([node("a", ref)]), catalog).nodes[0]?.newerVersion).toBe(newer);
  });
});

describe("blockBoxes and freeSpot", () => {
  it("gives each node its drawn box", () => {
    const placed = workflowDocument([node("a", "nms@1", { ui: { position: { x: 16, y: 8 } } })]);
    expect(blockBoxes(placed, CATALOG).get("a")).toEqual({ x: 16, y: 8, width: NODE_WIDTH, height: 128 });
  });

  it("places a new block one grid step clear of the others, sized by its ports", () => {
    // NMS at (0, 0) is 240 × 128 units; a new one asked for on top of it goes below, 24 units clear.
    const single = workflowDocument([node("a", "nms@1", { ui: { position: { x: 0, y: 0 } } })]);
    expect(freeSpot(single, CATALOG, { x: 2, y: 1 }, block())).toEqual({ x: 0, y: 168 });
  });
});
