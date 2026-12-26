import { describe, expect, it } from "vitest";
import { PREDICT_ELEMENTS, PREDICT_EXTRA_ROUTES } from "../../src/predict/predictRoutes";
import { pageRoute } from "../../src/app/routes";

describe("Predict routes", () => {
  it("puts the Runs page on the Predict tab and adds the run detail route", () => {
    expect(pageRoute("deployPredict").element).toBe(PREDICT_ELEMENTS.deployPredict);
    expect(PREDICT_EXTRA_ROUTES.map((route) => route.path)).toEqual(["deploy/predict/runs/:runId"]);
  });
});
