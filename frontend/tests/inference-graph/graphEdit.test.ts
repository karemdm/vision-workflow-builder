import { describe, expect, it } from "vitest";
import { indexByRef } from "../../src/inference-graph/blockCatalog";
import {
  addAfter,
  addNode,
  checkConnection,
  connect,
  connectOptions,
  duplicateNodes,
  kindsConnect,
  moveNodes,
  needsLayout,
  portKind,
  removeElements,
  tidyLayout,
} from "../../src/inference-graph/graphEdit";
import { savedPosition } from "../../src/inference-graph/graphModel";
import { CATALOG, CHAIN, block, edge, node, workflowDocument } from "../helpers/workflow";

/** An input block that makes an image, and a segmenter that makes instances. */
const IMAGE = block({ type: "image", category: "input", inputs: [], outputs: [{ name: "image", kind: "image", required: true }] });
const SEGMENT = block({
  type: "segment",
  category: "model",
  class_slot: true,
  inputs: [{ name: "image", kind: "image", required: true }],
  outputs: [{ name: "instances", kind: "instances", required: true }],
});
const BLOCKS = [...CATALOG, IMAGE, SEGMENT];
const BY_REF = indexByRef(BLOCKS);

/** Image → segment, then NMS (unconnected), all placed. */
const DOC = workflowDocument(
  [
    node("i", "image@1", { ui: { position: { x: 0, y: 0 } } }),
    node("g", "segment@1", { ui: { position: { x: 320, y: 0 } } }),
    node("n", "nms@1", { ui: { position: { x: 640, y: 0 } } }),
  ],
  [edge("i", "g", "image", "image")],
);

describe("kindsConnect", () => {
  it.each([
    ["image", "image", true],
    ["instances", "detections", true],
    ["detections", "instances", false],
    ["image", "detections", false],
  ])("%s to %s is %s", (source, target, ok) => {
    expect(kindsConnect(source, target)).toBe(ok);
  });
});

describe("portKind", () => {
  it.each([
    [{ node: "g", port: "instances" }, "output", "instances"],
    [{ node: "g", port: "image" }, "input", "image"],
    [{ node: "g", port: "image" }, "output", undefined],
    [{ node: "ghost", port: "image" }, "input", undefined],
  ] as const)("finds %j on the %s side", (endpoint, side, kind) => {
    expect(portKind(DOC, BY_REF, endpoint, side)).toBe(kind);
  });
});

describe("checkConnection", () => {
  it.each([
    ["an adapter", { node: "g", port: "instances" }, { node: "n", port: "detections" }, { ok: true, adapter: true }],
    ["the same node", { node: "n", port: "detections" }, { node: "n", port: "detections" }, { ok: false, problem: "self" }],
    ["an unknown port", { node: "i", port: "nope" }, { node: "g", port: "image" }, { ok: false, problem: "unknown" }],
    ["a kind mismatch", { node: "i", port: "image" }, { node: "n", port: "detections" }, { ok: false, problem: "kind", sourceKind: "image", targetKind: "detections" }],
  ])("answers %s", (_name, source, target, expected) => {
    expect(checkConnection(DOC, BY_REF, source, target)).toMatchObject(expected);
  });

  it("refuses a loop and names the connection it replaces", () => {
    const chain = workflowDocument([node("a"), node("b"), node("c")], [edge("a", "b"), edge("b", "c")]);
    const blocks = indexByRef(CATALOG);
    expect(checkConnection(chain, blocks, { node: "c", port: "detections" }, { node: "a", port: "detections" }).problem).toBe("loop");
    expect(checkConnection(chain, blocks, { node: "a", port: "detections" }, { node: "c", port: "detections" }).replaces?.id).toBe("b-c");
  });
});

describe("connect", () => {
  it("adds an edge and replaces the input's connection", () => {
    const once = connect(CHAIN, { node: "f", port: "detections" }, { node: "n", port: "detections" });
    expect(once.edges.map((entry) => entry.id)).toEqual(["f-s", "f.detections-n.detections"]);
    expect(CHAIN.edges).toHaveLength(2);
  });

  it("changes nothing for a connection that exists, and keeps edge ids unique", () => {
    expect(connect(CHAIN, { node: "f", port: "detections" }, { node: "s", port: "detections" })).toBe(CHAIN);
    const taken = workflowDocument(CHAIN.nodes, [{ ...edge("x", "y"), id: "f.detections-n.detections" }]);
    expect(connect(taken, { node: "f", port: "detections" }, { node: "n", port: "detections" }).edges.map((entry) => entry.id)).toEqual([
      "f.detections-n.detections",
      "f.detections-n.detections_2",
    ]);
  });
});

describe("removeElements", () => {
  it("removes nodes with their edges, and edges", () => {
    const left = removeElements(CHAIN, new Set(["s"]), new Set());
    expect([left.nodes.map((entry) => entry.id), left.edges]).toEqual([["f", "n"], []]);
    expect(removeElements(CHAIN, new Set(), new Set(["f-s"])).edges.map((entry) => entry.id)).toEqual(["s-n"]);
  });
});

describe("addNode", () => {
  it("adds a block with a free id at a free spot, with no class for a class slot", () => {
    const { document, id } = addNode(DOC, BLOCKS, SEGMENT, { x: 0, y: 400 });
    expect(id).toBe("segment");
    expect(document.nodes.at(-1)).toEqual({ id: "segment", block: "segment@1", params: {}, class_set: [], ui: { position: { x: 0, y: 400 } } });
    expect(addNode(document, BLOCKS, SEGMENT, { x: 0, y: 800 }).id).toBe("segment_2");
    expect(addNode(DOC, BLOCKS, IMAGE, { x: 0, y: 400 }).document.nodes.at(-1)?.class_set).toBeNull();
  });
});

describe("moveNodes", () => {
  it("writes ui.position only for nodes that moved", () => {
    const moved = moveNodes(DOC, new Map([["i", { x: 8, y: 16 }]]));
    expect(moved.nodes[0]?.ui).toEqual({ position: { x: 8, y: 16 } });
    expect(moved.nodes[1]).toBe(DOC.nodes[1]);
    expect(moveNodes(DOC, new Map([["i", { x: 0, y: 0 }]]))).toBe(DOC);
    expect(moveNodes(CHAIN, new Map([["f", { x: 0, y: 0 }]])).nodes[0]?.ui).toEqual({ position: { x: 0, y: 0 } });
  });
});

describe("duplicateNodes", () => {
  it("copies nodes with new ids, together and clear of their originals, with the edges between them only", () => {
    const { document, ids } = duplicateNodes(DOC, BLOCKS, new Set(["i", "g"]));
    expect(ids).toEqual(["i_2", "g_2"]);
    expect(document.nodes.slice(3).map((entry) => [entry.id, entry.ui.position])).toEqual([
      ["i_2", { x: 24, y: 144 }],
      ["g_2", { x: 344, y: 144 }],
    ]);
    expect(document.edges.at(-1)).toEqual({ id: "i-g_copy", source: { node: "i_2", port: "image" }, target: { node: "g_2", port: "image" } });
    expect(document.nodes.at(-1)?.ui.label).toBeUndefined();
    const copy = duplicateNodes(CHAIN, CATALOG, new Set(["n"]), new Map([["n", "NMS (copy)"]])).document.nodes.at(-1)?.ui;
    // A node without a saved position is copied from where the canvas draws it (640, 0), below it with the gap.
    expect(copy).toEqual({ position: { x: 664, y: 168 }, label: "NMS (copy)" });
    expect(duplicateNodes(CHAIN, CATALOG, new Set(["ghost"]))).toEqual({ document: CHAIN, ids: [] });
  });
});

describe("connectOptions", () => {
  it("lists the opposite ports of the other blocks in run order, with their checks", () => {
    const options = connectOptions(DOC, BY_REF, { node: "g", port: "instances" }, "output");
    expect(options.map((option) => [option.endpoint.node, option.endpoint.port, option.check.ok])).toEqual([
      ["n", "detections", true],
      ["n", "when", false],
    ]);
    const inputs = connectOptions(DOC, BY_REF, { node: "g", port: "image" }, "input");
    expect(inputs.map((option) => [option.endpoint.port, option.check.ok, option.check.replaces?.id])).toEqual([
      ["image", true, "i-g"],
      ["detections", false, undefined],
    ]);
  });
});

describe("addAfter", () => {
  it("places the block to the right and connects the one free compatible pair", () => {
    const result = addAfter(DOC, BLOCKS, block({ type: "class_filter" }), "g");
    expect(result.connected).toBe(true);
    expect(result.document.nodes.at(-1)?.ui.position).toEqual({ x: 640, y: 168 });
    expect(result.document.edges.at(-1)).toMatchObject({ source: { node: "g", port: "instances" }, target: { node: result.id, port: "detections" } });
  });

  it("leaves the block unconnected without exactly one pair", () => {
    expect(addAfter(DOC, BLOCKS, IMAGE, "n").connected).toBe(false);
    expect(addAfter(DOC, BLOCKS, IMAGE, "ghost").document.nodes.at(-1)?.ui.position).toEqual({ x: 320, y: 144 });
  });
});

/** The position of each node. */
const positions = (document: typeof CHAIN) => Object.fromEntries(document.nodes.map((entry) => [entry.id, savedPosition(entry.ui)]));

describe("tidyLayout", () => {
  it("lays everything out from the origin", () => {
    const tidy = positions(tidyLayout(CHAIN, CATALOG));
    expect([tidy.f, tidy.s?.x, tidy.n?.x]).toEqual([{ x: 0, y: 0 }, 320, 640]);
  });

  it("lays out a selection only, keeping its top-left corner", () => {
    const placed = workflowDocument(
      [node("a", "nms@1", { ui: { position: { x: 400, y: 800 } } }), node("b", "nms@1", { ui: { position: { x: 0, y: 0 } } }), node("c", "nms@1", { ui: { x: 5, y: 5 } })],
      [edge("a", "b")],
    );
    const tidy = positions(tidyLayout(placed, CATALOG, new Set(["a", "b"])));
    expect([tidy.a, tidy.b, tidy.c]).toEqual([{ x: 0, y: 0 }, { x: 320, y: 0 }, { x: 5, y: 5 }]);
  });

  it("changes nothing for an empty document", () => {
    const empty = workflowDocument();
    expect(tidyLayout(empty, CATALOG)).toBe(empty);
  });
});

describe("needsLayout", () => {
  it("is true when a node has no position", () => {
    expect(needsLayout(CHAIN)).toBe(true);
    expect(needsLayout(tidyLayout(CHAIN, CATALOG))).toBe(false);
  });
});
