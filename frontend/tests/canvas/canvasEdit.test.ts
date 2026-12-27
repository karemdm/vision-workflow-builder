import { describe, expect, it } from "vitest";
import { EMPTY_DOCUMENT, addAfter, addNode, blockRef, duplicateNodes, link, moveNodes, removeElements, tidyDocument, uniqueId, withPositions } from "../../src/canvas/canvasEdit";
import { savedPosition } from "../../src/canvas/canvasGraph";
import type { PipelineDocument } from "../../src/pipeline/pipelineApi";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, pipelineBlock, present } from "../helpers/pipeline";

const importBlock = pipelineBlock("import_data");
const predictBlock = pipelineBlock("predict");

describe("ids and references", () => {
  it("pins a block reference and finds the first free id", () => {
    expect(blockRef(predictBlock)).toBe("predict@1");
    expect(uniqueId("e", new Set(["e_1", "e_3"]))).toBe("e_2");
  });
});

describe("withPositions", () => {
  it("keeps a document whose nodes all have a position, and places the others as the canvas draws them", () => {
    expect(withPositions(IMPORT_PREDICT, PIPELINE_BLOCKS)).toBe(IMPORT_PREDICT);
    const bare = { ...IMPORT_PREDICT, nodes: IMPORT_PREDICT.nodes.map((node) => ({ ...node, ui: {} })) };
    const placed = withPositions(bare, PIPELINE_BLOCKS);
    expect(placed.nodes.every((node) => savedPosition(node.ui) !== undefined)).toBe(true);
    expect(savedPosition(present(placed.nodes[1]).ui)?.x).toBeGreaterThan(savedPosition(present(placed.nodes[0]).ui)?.x ?? 0);
  });
});

describe("addNode", () => {
  it("adds a node without params at a free spot, numbered after its type", () => {
    const first = addNode(EMPTY_DOCUMENT, PIPELINE_BLOCKS, importBlock, { x: 0, y: 0 });
    const second = addNode(first.document, PIPELINE_BLOCKS, importBlock, { x: 0, y: 0 });
    expect([first.id, second.id]).toEqual(["import_data_1", "import_data_2"]);
    expect(present(second.document.nodes[1])).toMatchObject({ block: "import_data@1", title: null, params: {} });
    expect(second.position).not.toEqual(first.position);
    expect(second.linked).toBe(false);
  });
});

describe("link", () => {
  it("adds a link, and an input that takes one link drops its current one", () => {
    const withModel = { ...IMPORT_PREDICT, nodes: [...IMPORT_PREDICT.nodes, { id: "m", block: "predict@1", title: null, params: {}, ui: {} }] };
    const many = link(withModel, PIPELINE_BLOCKS, { node: "import_1", port: "items" }, { node: "m", port: "items" });
    expect(many.edges.map((edge) => edge.id)).toEqual(["e1", "e_1"]);
    const single: PipelineDocument = { ...many, edges: [...many.edges, { id: "x", source: { node: "m", port: "predictions" }, target: { node: "predict_1", port: "model" }, binding: null }] };
    const replaced = link(single, PIPELINE_BLOCKS, { node: "import_1", port: "items" }, { node: "predict_1", port: "model" });
    expect(replaced.edges.filter((edge) => edge.target.port === "model").map((edge) => edge.id)).toEqual(["e_2"]);
  });
});

describe("addAfter", () => {
  it("adds to the right of a block and links when exactly one pair fits", () => {
    const start = addNode(EMPTY_DOCUMENT, PIPELINE_BLOCKS, importBlock, { x: 0, y: 0 });
    const added = addAfter(start.document, PIPELINE_BLOCKS, predictBlock, start.id);
    expect(added.linked).toBe(true);
    expect(added.position.x).toBeGreaterThan(start.position.x);
    expect(added.document.edges).toEqual([{ id: "e_1", source: { node: start.id, port: "items" }, target: { node: added.id, port: "items" }, binding: null }]);
  });

  it("does not link when no pair fits, nor after an unknown block", () => {
    expect(addAfter(IMPORT_PREDICT, PIPELINE_BLOCKS, importBlock, "predict_1").linked).toBe(false);
    expect(addAfter(IMPORT_PREDICT, PIPELINE_BLOCKS, predictBlock, "gone").linked).toBe(false);
  });
});

describe("removeElements and moveNodes", () => {
  it("removes a node with its links, and keeps the document when nothing goes", () => {
    expect(removeElements(IMPORT_PREDICT, new Set(["import_1"]), new Set())).toMatchObject({ nodes: [{ id: "predict_1" }], edges: [] });
    expect(removeElements(IMPORT_PREDICT, new Set(), new Set(["e1"])).edges).toEqual([]);
    expect(removeElements(IMPORT_PREDICT, new Set(["gone"]), new Set())).toBe(IMPORT_PREDICT);
  });

  it("moves only the positions, and keeps the document when no node of it moved", () => {
    const moved = moveNodes(IMPORT_PREDICT, new Map([["predict_1", { x: 8, y: 16 }]]));
    expect(present(moved.nodes[1]).ui).toEqual({ position: { x: 8, y: 16 } });
    expect(moveNodes(IMPORT_PREDICT, new Map([["gone", { x: 0, y: 0 }]]))).toBe(IMPORT_PREDICT);
  });
});

describe("duplicateNodes", () => {
  it("copies the params of each block without its title or links, below and right of it", () => {
    const titled = { ...IMPORT_PREDICT, nodes: IMPORT_PREDICT.nodes.map((node) => ({ ...node, title: "Site A" })) };
    const { document, ids } = duplicateNodes(titled, PIPELINE_BLOCKS, new Set(["import_1"]));
    expect(ids).toEqual(["import_data_1"]);
    expect(document.nodes).toHaveLength(3);
    const copy = present(document.nodes[2]);
    expect(copy).toMatchObject({ id: "import_data_1", title: null, params: { source_path: "D:/clips" } });
    expect(copy.params).not.toBe(present(titled.nodes[0]).params);
    expect(document.edges).toHaveLength(1);
  });
});

describe("tidyDocument", () => {
  it("lays the blocks out left to right, and keeps an empty canvas", () => {
    const stacked = moveNodes(IMPORT_PREDICT, new Map([["predict_1", { x: 0, y: 0 }]]));
    const tidied = tidyDocument(stacked, PIPELINE_BLOCKS);
    expect(savedPosition(present(tidied.nodes[1]).ui)?.x).toBeGreaterThan(savedPosition(present(tidied.nodes[0]).ui)?.x ?? 0);
    expect(tidyDocument(EMPTY_DOCUMENT, PIPELINE_BLOCKS)).toBe(EMPTY_DOCUMENT);
  });
});
