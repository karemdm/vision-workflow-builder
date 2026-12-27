import { describe, expect, it } from "vitest";
import { NODE_WIDTH, buildCanvasGraph, findBlock, nodeHeight, runOrder, savedPosition } from "../../src/canvas/canvasGraph";
import type { PipelineDocument, PipelineNode } from "../../src/pipeline/pipelineApi";
import { IMPORT_PREDICT, PIPELINE_BLOCKS } from "../helpers/pipeline";

/** A document node with defaults. */
function node(id: string, block = "import_data@1", ui: Record<string, unknown> = {}, title: string | null = null): PipelineNode {
  return { id, block, title, params: {}, ui };
}

/** An edge from the `items` output of one node to the `items` input of another. */
function edge(id: string, from: string, to: string, binding: "current" | null = null) {
  return { id, source: { node: from, port: "items" }, target: { node: to, port: "items" }, binding };
}

describe("findBlock", () => {
  it("finds a block by its pinned reference and nothing else", () => {
    expect(findBlock(PIPELINE_BLOCKS, "predict@1")?.type).toBe("predict");
    expect(findBlock(PIPELINE_BLOCKS, "predict@2")).toBeUndefined();
    expect(findBlock(PIPELINE_BLOCKS, "predict")).toBeUndefined();
  });
});

describe("runOrder", () => {
  it("puts every node after its sources and keeps the saved order for ties", () => {
    const nodes = [node("c"), node("a"), node("b"), node("d")];
    expect(runOrder(nodes, [edge("1", "a", "b"), edge("2", "b", "c")])).toEqual(["a", "b", "c", "d"]);
  });

  it("ends with the nodes of a loop, in saved order", () => {
    const nodes = [node("a"), node("b"), node("c")];
    expect(runOrder(nodes, [edge("1", "b", "c"), edge("2", "c", "b")])).toEqual(["a", "b", "c"]);
  });
});

describe("savedPosition", () => {
  it.each([
    [{ position: { x: 8, y: 16 } }, { x: 8, y: 16 }],
    [{ x: 4, y: 5 }, { x: 4, y: 5 }],
    [{ position: { x: "8", y: 16 } }, undefined],
    [{ position: null }, undefined],
    [{}, undefined],
    [{ x: Number.POSITIVE_INFINITY, y: 0 }, undefined],
  ])("reads %j as %j", (ui, expected) => {
    expect(savedPosition(ui)).toEqual(expected);
  });
});

describe("nodeHeight", () => {
  it("grows by one row for each row of ports", () => {
    expect(nodeHeight(0, 1)).toBe(nodeHeight(1, 0));
    expect(nodeHeight(2, 1)).toBeGreaterThan(nodeHeight(1, 1));
  });
});

describe("buildCanvasGraph", () => {
  it("draws the blocks with the ports of the catalogue and the saved positions", () => {
    const { model } = buildCanvasGraph(IMPORT_PREDICT, PIPELINE_BLOCKS);
    expect(model.nodes.map((entry) => entry.id)).toEqual(["import_1", "predict_1"]);
    expect(model.nodes[1]?.position).toEqual({ x: 320, y: 0 });
    expect(model.nodes[0]?.inputs).toEqual([]);
    expect(model.nodes[0]?.outputs).toEqual([{ name: "items", kind: "items", many: true, required: true }]);
    expect(model.nodes[1]?.inputs.map((port) => port.name)).toEqual(["items", "model"]);
    expect(model.edges).toEqual([{ id: "e1", source: { node: "import_1", port: "items" }, target: { node: "predict_1", port: "items" }, dashed: false }]);
  });

  it("lists the nodes in run order and the edges by the run order of their ends", () => {
    const zero = { x: 0, y: 0 };
    const document: PipelineDocument = {
      schema_version: 1,
      nodes: [node("p", "predict@1", zero), node("i", "import_data@1", zero), node("p2", "predict@1", zero)],
      edges: [edge("b", "i", "p2"), edge("a", "i", "p")],
    };
    const { model } = buildCanvasGraph(document, PIPELINE_BLOCKS);
    expect(model.nodes.map((entry) => entry.id)).toEqual(["i", "p", "p2"]);
    expect(model.edges.map((entry) => entry.id)).toEqual(["a", "b"]);
  });

  it("places a block without a saved position to the right of the placed ones", () => {
    const document: PipelineDocument = { schema_version: 1, nodes: [node("a", "import_data@1", { x: 40, y: 0 }), node("b")], edges: [] };
    const { model } = buildCanvasGraph(document, PIPELINE_BLOCKS);
    expect(model.nodes[0]?.position).toEqual({ x: 40, y: 0 });
    expect(model.nodes[1]?.position.x).toBeGreaterThanOrEqual(40 + NODE_WIDTH);
  });

  it("lays out a canvas without any saved position from the left", () => {
    const document: PipelineDocument = { schema_version: 1, nodes: [node("a"), node("b", "predict@1")], edges: [edge("e", "a", "b")] };
    const { model } = buildCanvasGraph(document, PIPELINE_BLOCKS);
    expect(model.nodes[0]?.position.x).toBe(0);
    expect(model.nodes[1]?.position.x).toBeGreaterThan(NODE_WIDTH);
  });

  it("keeps a block that is not installed, without ports", () => {
    const { model, nodes } = buildCanvasGraph({ schema_version: 1, nodes: [node("x", "gone@3", { x: 0, y: 0 })], edges: [] }, PIPELINE_BLOCKS);
    expect(model.nodes[0]).toMatchObject({ type: "gone@3", inputs: [], outputs: [] });
    expect(nodes.get("x")?.block).toBeUndefined();
  });

  it("numbers the blocks of one type in saved order and passes on the title", () => {
    const zero = { x: 0, y: 0 };
    const document: PipelineDocument = { schema_version: 1, nodes: [node("a", "import_data@1", zero), node("b", "import_data@1", zero, "Site B")], edges: [] };
    const { ordinals, model } = buildCanvasGraph(document, PIPELINE_BLOCKS);
    expect([ordinals.get("a"), ordinals.get("b")]).toEqual([1, 2]);
    expect(model.nodes.map((entry) => entry.title)).toEqual(["", "Site B"]);
  });

  it("drops the edges to a block the document does not hold and draws a current-model link dashed", () => {
    const zero = { x: 0, y: 0 };
    const document: PipelineDocument = { schema_version: 1, nodes: [node("a", "import_data@1", zero), node("b", "predict@1", zero)], edges: [edge("ok", "a", "b", "current"), edge("lost", "a", "zzz")] };
    expect(buildCanvasGraph(document, PIPELINE_BLOCKS).model.edges).toEqual([expect.objectContaining({ id: "ok", dashed: true })]);
  });
});
