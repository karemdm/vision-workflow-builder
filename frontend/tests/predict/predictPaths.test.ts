import { describe, expect, it } from "vitest";
import { predictPaths } from "../../src/predict/predictPaths";

describe("predictPaths", () => {
  it("links to the Prediction steps tab of the block, at a version when one is given, and encodes the ids", () => {
    expect(predictPaths.editor("demo", "predict_1")).toBe("/p/demo/blocks/predict_1/graph");
    expect(predictPaths.editor("demo", "a/b", 4)).toBe("/p/demo/blocks/a%2Fb/graph?v=4");
  });
});
