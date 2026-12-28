import { describe, expect, it } from "vitest";
import { foldName, matchCount } from "../../../src/inference-graph/inspector/modelFacts";
import { catalogClass } from "../../helpers/inspector";

describe("modelFacts", () => {
  it("folds names for matching, and counts the model classes the active project classes name", () => {
    expect(foldName("  Pássaro ")).toBe("passaro");
    const catalog = [catalogClass("c1", "Car"), { ...catalogClass("c2", "bus"), archived: true }];
    expect(matchCount(["car", "bus", "pessoa"], catalog)).toBe(1);
  });
});
