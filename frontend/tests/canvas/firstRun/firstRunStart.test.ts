import { describe, expect, it } from "vitest";
import { EMPTY_DOCUMENT } from "../../../src/canvas/canvasEdit";
import { IMPORT_TYPE, PREDICT_TYPE, blockOfType, importStart, modelStart } from "../../../src/canvas/firstRun/firstRunStart";
import { PIPELINE_BLOCKS, pipelineBlock } from "../../helpers/pipeline";

const importBlock = pipelineBlock(IMPORT_TYPE);
const predictBlock = pipelineBlock(PREDICT_TYPE);

describe("blockOfType", () => {
  it("finds a registered block, and nothing for an unknown type", () => {
    expect(blockOfType(PIPELINE_BLOCKS, PREDICT_TYPE)).toBe(predictBlock);
    expect(blockOfType(PIPELINE_BLOCKS, "train")).toBeUndefined();
  });
});

describe("importStart", () => {
  it("adds one Import block without params and opens it", () => {
    const start = importStart(EMPTY_DOCUMENT, PIPELINE_BLOCKS, importBlock);
    expect(start.document.nodes).toMatchObject([{ id: "import_data_1", block: "import_data@1", params: {} }]);
    expect(start.document.edges).toEqual([]);
    expect(start).toMatchObject({ open: "import_data_1", block: importBlock });
    expect(EMPTY_DOCUMENT.nodes).toEqual([]);
  });
});

describe("modelStart", () => {
  it("adds Import then Predict linked, with the model in Predict's params, and opens Predict", () => {
    const start = modelStart(EMPTY_DOCUMENT, PIPELINE_BLOCKS, { importBlock, predictBlock }, "m1");
    expect(start.document.nodes.map((node) => [node.id, node.params])).toEqual([
      ["import_data_1", {}],
      ["predict_1", { model_id: "m1" }],
    ]);
    expect(start.document.edges).toMatchObject([{ source: { node: "import_data_1", port: "items" }, target: { node: "predict_1", port: "items" } }]);
    expect(start).toMatchObject({ open: "predict_1", tab: "parameters", block: predictBlock });
  });
});
