import { describe, expect, it } from "vitest";
import { readSeed, seedState } from "../../../../src/blocks/predict/graph/seed";
import { WITH_OUTPUT } from "../../../helpers/predict";

describe("seed", () => {
  it("reads back the document of its navigation state", () => {
    expect(readSeed(seedState(WITH_OUTPUT))).toBe(WITH_OUTPUT);
  });

  it.each([null, "x", {}, { seed: { nodes: [] } }])("ignores a state without a document: %j", (state) => {
    expect(readSeed(state)).toBeNull();
  });
});
