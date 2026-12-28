import { describe, expect, it } from "vitest";
import {
  IMPLICIT,
  implicitSteps,
  modelToPreselect,
  paramsHint,
  readPredictValues,
  withGraph,
  withModel,
  type HintInput,
  type ParamsHint,
} from "../../../../src/blocks/predict/parameters/predictParams";
import { catalogClass } from "../../../helpers/inspector";
import { projectModel } from "../../../helpers/settings";

const DETECTOR = projectModel();
const ZERO_SHOT = projectModel({ id: "z1", task: "zero_shot_detection" });

/** A hint input with a picked detector over the implicit graph, everything loaded; override what the case is about. */
function input(overrides: Partial<HintInput> = {}): HintInput {
  return {
    values: { modelId: "m1", graph: IMPLICIT },
    models: [DETECTOR, ZERO_SHOT],
    classes: [catalogClass("c1", "Car")],
    versionCount: 2,
    hasOutput: true,
    ...overrides,
  };
}

describe("readPredictValues", () => {
  it.each([
    [{}, { modelId: null, graph: IMPLICIT }],
    [{ model_id: "", graph: "x" }, { modelId: null, graph: IMPLICIT }],
    [{ model_id: "m1", graph: { mode: "implicit" } }, { modelId: "m1", graph: IMPLICIT }],
    [{ graph: { mode: "version", number: 4 } }, { modelId: null, graph: { mode: "version", number: 4 } }],
    [{ graph: { mode: "version", number: 0 } }, { modelId: null, graph: { mode: "version", number: null } }],
    [{ graph: { mode: "version", number: null } }, { modelId: null, graph: { mode: "version", number: null } }],
  ])("reads %j", (params, expected) => {
    expect(readPredictValues(params)).toEqual(expected);
  });
});

describe("withModel and withGraph", () => {
  it("change one parameter and keep the others", () => {
    const params = { model_id: "m1", graph: IMPLICIT, scope: "all" };
    expect(withModel(params, null)).toEqual({ model_id: null, graph: IMPLICIT, scope: "all" });
    expect(withGraph(params, { mode: "version", number: 2 })).toEqual({ model_id: "m1", graph: { mode: "version", number: 2 }, scope: "all" });
  });
});

describe("implicitSteps", () => {
  it.each([
    ["detection", ["input", "detect", "output"]],
    ["classification", ["input", "classify", "output"]],
    ["semantic_segmentation", ["input", "segment_semantic", "output"]],
    ["zero_shot_detection", null],
    ["toString", null],
  ])("gives the steps of %s", (task, steps) => {
    expect(implicitSteps(task)).toEqual(steps);
  });
});

describe("paramsHint", () => {
  it.each<[string, Partial<HintInput>, ParamsHint | null]>([
    ["nothing blocks a matching detector", {}, null],
    ["a model the project no longer has", { values: { modelId: "gone", graph: IMPLICIT } }, "modelMissing"],
    ["no model over the implicit graph", { values: { modelId: null, graph: IMPLICIT } }, "predict_no_model"],
    ["a zero-shot model over the implicit graph", { values: { modelId: "z1", graph: IMPLICIT } }, "predict_needs_graph"],
    ["no class in common", { classes: [catalogClass("c1", "dog")] }, "predict_no_class_match"],
    ["classes still loading", { classes: undefined, values: { modelId: "m1", graph: IMPLICIT } }, null],
    ["models still loading", { models: undefined }, null],
    ["an item graph without a model", { values: { modelId: null, graph: { mode: "version", number: null } } }, null],
    ["an item graph with no saved version", { values: { modelId: null, graph: { mode: "version", number: null } }, versionCount: 0 }, "noVersion"],
    ["an item graph without Output", { values: { modelId: null, graph: { mode: "version", number: 2 } }, hasOutput: false }, "prediction_no_output"],
  ])("%s", (_case, overrides, hint) => {
    expect(paramsHint(input(overrides))).toBe(hint);
  });
});

describe("modelToPreselect", () => {
  it("picks the only model of the project for the implicit graph, and nothing otherwise", () => {
    const none = { modelId: null, graph: IMPLICIT };
    expect(modelToPreselect(none, [DETECTOR])).toBe("m1");
    expect(modelToPreselect(none, [DETECTOR, ZERO_SHOT])).toBeNull();
    expect(modelToPreselect(none, undefined)).toBeNull();
    expect(modelToPreselect({ modelId: "m9", graph: IMPLICIT }, [DETECTOR])).toBeNull();
    expect(modelToPreselect({ modelId: null, graph: { mode: "version", number: null } }, [DETECTOR])).toBeNull();
  });
});
