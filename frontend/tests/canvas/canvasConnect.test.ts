import { describe, expect, it } from "vitest";
import { checkLink, linkOptions, linkPairs, nextBlocks, portOf } from "../../src/canvas/canvasConnect";
import type { PipelineBlockType, PipelineDocument } from "../../src/pipeline/pipelineApi";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, pipelineBlock } from "../helpers/pipeline";

/** A Predict that takes one items link and gives items, so links can chain and loop. */
const RELAY: PipelineBlockType = {
  ...pipelineBlock("predict"),
  type: "relay",
  ports: { inputs: [{ name: "items", kind: "items", many: false, required: true }], outputs: [{ name: "items", kind: "items", many: true, required: true }] },
  suggested_next: [],
};
const CATALOGUE = [...PIPELINE_BLOCKS, RELAY];

/** Import → relay_1 → relay_2, and a second Import. */
const CHAIN: PipelineDocument = {
  schema_version: 1,
  nodes: [
    { id: "import_1", block: "import_data@1", title: null, params: {}, ui: {} },
    { id: "relay_1", block: "relay@1", title: null, params: {}, ui: {} },
    { id: "relay_2", block: "relay@1", title: null, params: {}, ui: {} },
    { id: "import_2", block: "import_data@1", title: null, params: {}, ui: {} },
  ],
  edges: [
    { id: "e1", source: { node: "import_1", port: "items" }, target: { node: "relay_1", port: "items" }, binding: null },
    { id: "e2", source: { node: "relay_1", port: "items" }, target: { node: "relay_2", port: "items" }, binding: null },
  ],
};

const end = (node: string, port = "items") => ({ node, port });

describe("portOf", () => {
  it("finds a port on its side, and nothing for an unknown node or port", () => {
    expect(portOf(IMPORT_PREDICT, PIPELINE_BLOCKS, end("predict_1", "model"), "input")?.kind).toBe("model");
    expect(portOf(IMPORT_PREDICT, PIPELINE_BLOCKS, end("predict_1", "model"), "output")).toBeUndefined();
    expect(portOf(IMPORT_PREDICT, PIPELINE_BLOCKS, end("gone"), "input")).toBeUndefined();
  });
});

describe("checkLink", () => {
  it.each([
    ["self", end("relay_1"), end("relay_1")],
    ["unknown", end("import_1", "nope"), end("relay_1")],
    ["kind", end("import_2"), end("relay_1")],
    ["duplicate", end("import_1"), end("relay_1")],
    ["loop", end("relay_2"), end("relay_1")],
  ])("refuses a %s link", (problem, source, target) => {
    const catalogue = problem === "kind" ? CATALOGUE.map((block) => (block.type === "relay" ? { ...block, ports: { ...block.ports, inputs: [{ name: "items", kind: "model", many: false, required: true }] } } : block)) : CATALOGUE;
    expect(checkLink(CHAIN, catalogue, source, target)).toMatchObject({ ok: false, problem });
  });

  it("says which link a one-link input drops, and none for an input that takes any number", () => {
    expect(checkLink(CHAIN, CATALOGUE, end("import_2"), end("relay_1")).replaces?.id).toBe("e1");
    expect(checkLink(IMPORT_PREDICT, PIPELINE_BLOCKS, end("import_1"), end("predict_1")).ok).toBe(false);
    const second = { ...IMPORT_PREDICT, nodes: [...IMPORT_PREDICT.nodes, { id: "import_2", block: "import_data@1", title: null, params: {}, ui: {} }] };
    expect(checkLink(second, PIPELINE_BLOCKS, end("import_2"), end("predict_1"))).toEqual({ ok: true, sourceKind: "items", targetKind: "items", replaces: undefined });
  });
});

describe("linkOptions", () => {
  it("lists the inputs of the other blocks in run order for an output, each with its check", () => {
    const options = linkOptions(CHAIN, CATALOGUE, end("import_2"), "output");
    expect(options.map((option) => [option.endpoint.node, option.check.ok])).toEqual([
      ["relay_1", true],
      ["relay_2", true],
    ]);
  });

  it("lists the outputs of the other blocks for an input", () => {
    expect(linkOptions(CHAIN, CATALOGUE, end("relay_1"), "input").map((option) => option.endpoint.node)).toEqual(["import_1", "relay_2", "import_2"]);
  });
});

describe("linkPairs", () => {
  it("lists the output–input pairs that fit between two blocks", () => {
    expect(linkPairs(CHAIN, CATALOGUE, "import_2", "relay_2")).toEqual([[end("import_2"), end("relay_2")]]);
    expect(linkPairs(CHAIN, CATALOGUE, "relay_2", "relay_1")).toEqual([]);
  });
});

describe("nextBlocks", () => {
  it("offers the blocks that take an output's kind, the suggested ones first", () => {
    expect(nextBlocks(CHAIN, CATALOGUE, "import_1").map((block) => block.type)).toEqual(["predict", "relay"]);
    expect(nextBlocks(CHAIN, [RELAY, ...PIPELINE_BLOCKS], "import_1").map((block) => block.type)).toEqual(["predict", "relay"]);
  });

  it("offers nothing for an unknown node or a block without outputs that fit", () => {
    expect(nextBlocks(CHAIN, CATALOGUE, "gone")).toEqual([]);
    expect(nextBlocks(IMPORT_PREDICT, PIPELINE_BLOCKS, "predict_1")).toEqual([]);
  });
});
