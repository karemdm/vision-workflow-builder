import { describe, expect, it } from "vitest";
import { predictPaths } from "../../src/predict/predictPaths";

describe("predictPaths", () => {
  it("builds the Predict paths of a project and encodes the ids", () => {
    expect(predictPaths.runs("demo")).toBe("/p/demo/deploy/predict");
    expect(predictPaths.run("demo", "a/b")).toBe("/p/demo/deploy/predict/runs/a%2Fb");
    expect(predictPaths.editor("demo")).toBe("/p/demo/workflow");
    expect(predictPaths.editor("demo", 4)).toBe("/p/demo/workflow?v=4");
    expect(predictPaths.models("demo")).toBe("/p/demo/models");
  });
});
