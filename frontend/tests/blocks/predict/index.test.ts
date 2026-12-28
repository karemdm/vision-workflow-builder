import { describe, expect, it } from "vitest";
import predict from "../../../src/blocks/predict";
import { PredictionSteps } from "../../../src/blocks/predict/graph/PredictionSteps";
import { PredictParameters, PredictParametersNote } from "../../../src/blocks/predict/parameters/PredictParameters";
import { PredictResults } from "../../../src/blocks/predict/results/PredictResults";

describe("the Predict block UI", () => {
  it("lands on Results, then has Prediction steps and its own Parameters, both open before its input ran", () => {
    expect(predict.tabs).toEqual([
      { id: "results", labelKey: "blocks.predict.results.tab" },
      { id: "graph", labelKey: "blocks.predict.steps.tab", needsNoInput: true },
      { id: "parameters", labelKey: "stage.tabs.parameters", needsNoInput: true },
    ]);
    expect(predict.defaultView).toBe("results");
    expect(predict.Results).toBe(PredictResults);
    expect(predict.work).toEqual({ graph: PredictionSteps, parameters: PredictParameters });
    expect(predict.ownParameters).toBe(true);
    expect(predict.Parameters).toBe(PredictParametersNote);
  });
});
