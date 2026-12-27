import { describe, expect, it } from "vitest";
import { canvasAdapter } from "../../src/canvas/canvasAdapter";
import type { PipelineDocument } from "../../src/pipeline/pipelineApi";
import { describeGraphAdapter } from "../helpers/graphAdapterContract";
import { IMPORT_PREDICT, PIPELINE_BLOCKS } from "../helpers/pipeline";

/** Import → Predict with a second Import that is not linked yet. */
const TWO_IMPORTS: PipelineDocument = {
  ...IMPORT_PREDICT,
  nodes: [...IMPORT_PREDICT.nodes, { id: "import_2", block: "import_data@1", title: null, params: {}, ui: { position: { x: 0, y: 200 } } }],
};

describeGraphAdapter("canvas documents", () => ({
  adapter: canvasAdapter(PIPELINE_BLOCKS),
  document: TWO_IMPORTS,
  newType: "predict@1",
  connection: { source: { node: "import_2", port: "items" }, target: { node: "predict_1", port: "items" } },
}));

describe("canvasAdapter", () => {
  const adapter = canvasAdapter(PIPELINE_BLOCKS);

  it("renames a block, and an empty title gives back the numbered default", () => {
    const renamed = adapter.applyEdit(IMPORT_PREDICT, { op: "rename", node: "import_1", title: "  Site A " });
    expect(renamed.nodes[0]?.title).toBe("Site A");
    expect(adapter.applyEdit(renamed, { op: "rename", node: "import_1", title: " " }).nodes[0]?.title).toBeNull();
    expect(adapter.applyEdit(IMPORT_PREDICT, { op: "rename", node: "gone", title: "x" })).toBe(IMPORT_PREDICT);
  });

  it("adds nothing for a block the catalogue does not have, and links only equal kinds", () => {
    expect(adapter.newNode("gone@1", { x: 0, y: 0 }, IMPORT_PREDICT)).toBe(IMPORT_PREDICT);
    const port = (kind: string) => ({ name: "p", kind, many: false, required: true });
    expect([adapter.kindsConnect(port("items"), port("items")), adapter.kindsConnect(port("items"), port("model"))]).toEqual([true, false]);
  });
});
