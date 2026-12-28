import { describe, expect, it } from "vitest";
import { fieldText } from "../../src/canvas/canvasParamText";
import { createI18n } from "../../src/i18n/i18n";
import { projectModel } from "../helpers/settings";

const t = createI18n("en").t;
const pt = createI18n("pt").t;
const MODELS = [projectModel({ id: "3f9a2c", name: "Street detector" }), projectModel({ id: "long", name: "m".repeat(50) })];
const VERSION_3 = { mode: "version", number: 3 };

describe("fieldText of model_id", () => {
  it.each([
    [{ model_id: "3f9a2c" }, "Street detector"],
    [{ model_id: "long" }, `${"m".repeat(40)}\u2026`],
    [{ model_id: "gone" }, "model not in this project"],
    [{ model_id: null }, "no model chosen"],
    [{ model_id: "" }, "no model chosen"],
    [{ model_id: null, graph: VERSION_3 }, undefined],
  ])("writes %j as %s", (params, text) => {
    expect(fieldText("model_id", params, { models: MODELS }, t)).toBe(text);
  });

  it("waits for the models rather than show the id", () => {
    expect(fieldText("model_id", { model_id: "3f9a2c" }, {}, t)).toBeUndefined();
  });

  it("says a missing model in Portuguese too", () => {
    expect([fieldText("model_id", { model_id: "gone" }, { models: MODELS }, pt), fieldText("model_id", {}, {}, pt)]).toEqual(["modelo fora deste projeto", "nenhum modelo escolhido"]);
  });
});

describe("fieldText of graph", () => {
  it.each([
    [VERSION_3, "item graph v3"],
    [{ mode: "version", number: null }, "latest item graph"],
    [{ mode: "implicit" }, undefined],
    [undefined, undefined],
  ])("writes %j as %s", (graph, text) => {
    expect(fieldText("graph", { graph }, {}, t)).toBe(text);
  });
});
