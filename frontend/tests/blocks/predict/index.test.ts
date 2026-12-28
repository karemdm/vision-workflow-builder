import { describe, expect, it } from "vitest";
import predict from "../../../src/blocks/predict";
import { PredictionSteps } from "../../../src/blocks/predict/graph/PredictionSteps";
import { PredictResults } from "../../../src/blocks/predict/results/PredictResults";

describe("the Predict block UI", () => {
  it("lands on Results, drawn by the Predict results, and has Prediction steps, which opens before its input ran", () => {
    expect(predict.tabs).toEqual([
      { id: "results", labelKey: "blocks.predict.results.tab" },
      { id: "graph", labelKey: "blocks.predict.steps.tab", needsNoInput: true },
    ]);
    expect(predict.defaultView).toBe("results");
    expect(predict.Results).toBe(PredictResults);
    expect(predict.work?.graph).toBe(PredictionSteps);
  });
});
