import { describe, expect, it } from "vitest";
import { STAGES, getStage, stagePath, type StageId } from "../../src/navigation/stages";

describe("stages", () => {
  it("follow the order of the work", () => {
    expect(STAGES.map((stage) => stage.id)).toEqual([
      "overview",
      "workflow",
      "data",
      "label",
      "train",
      "results",
      "models",
      "deploy",
      "settings",
    ]);
  });

  it("build their paths", () => {
    expect(stagePath("demo", getStage("overview"))).toBe("/p/demo");
    expect(stagePath("demo", getStage("data"))).toBe("/p/demo/data");
  });

  it("refuse an unknown stage", () => {
    expect(() => getStage("nope" as StageId)).toThrow("Unknown stage");
  });
});
