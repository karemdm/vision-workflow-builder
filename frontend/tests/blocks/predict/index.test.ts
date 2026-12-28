import { describe, expect, it } from "vitest";
import predict from "../../../src/blocks/predict";
import { PredictResults } from "../../../src/blocks/predict/results/PredictResults";

describe("the Predict block UI", () => {
  it("has one Results tab, opened by default, drawn by the Predict results", () => {
    expect(predict.tabs).toEqual([{ id: "results", labelKey: "blocks.predict.results.tab" }]);
    expect(predict.defaultView).toBe("results");
    expect(predict.Results).toBe(PredictResults);
  });
});
