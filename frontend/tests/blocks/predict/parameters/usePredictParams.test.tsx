import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { readSwitch, writeSwitch } from "../../../../src/blocks/predict/parameters/editAsGraph";
import { usePredictParams } from "../../../../src/blocks/predict/parameters/usePredictParams";
import { pipelineVersion } from "../../../helpers/pipeline";
import { versionSummary, WITH_OUTPUT, WITHOUT_OUTPUT } from "../../../helpers/predict";
import { installParamsApi, predictCanvas } from "../../../helpers/predictParams";
import { Providers } from "../../../helpers/render";
import { projectModel } from "../../../helpers/settings";

/** Renders the hook over canvas v3 with the given Predict parameters. */
function renderParams(params: Record<string, unknown>, editable = true) {
  const version = pipelineVersion(3, predictCanvas(params));
  return renderHook(() => usePredictParams("demo", version, "predict_1", editable), { wrapper: Providers });
}

describe("usePredictParams", () => {
  it("picks the project's only model in the canvas draft", async () => {
    installParamsApi();
    const { result } = renderParams({});
    await waitFor(() => expect(result.current.values.modelId).toBe("m1"));
    expect(result.current.draft.dirty).toBe(true);
    expect(result.current.model?.name).toBe("Detector");
    expect(result.current.hint).toBeNull();
  });

  it("picks nothing on an archived project, and says a model is missing", async () => {
    installParamsApi();
    const { result } = renderParams({}, false);
    await waitFor(() => expect(result.current.models).toHaveLength(1));
    expect(result.current.values.modelId).toBeNull();
    expect(result.current.hint).toBe("predict_no_model");
  });

  it("runs the latest item graph version and reads its steps", async () => {
    installParamsApi({ models: [], graphs: [versionSummary(5), versionSummary(4)], documents: { 5: WITH_OUTPUT, 4: WITHOUT_OUTPUT } });
    const { result } = renderParams({ graph: { mode: "version", number: null } });
    await waitFor(() => expect(result.current.path).toEqual(["Input", "Keep best", "Output"]));
    expect(result.current.versionNumber).toBe(5);
    expect(result.current.hint).toBeNull();
    act(() => result.current.setGraph({ mode: "version", number: 4 }));
    await waitFor(() => expect(result.current.hint).toBe("prediction_no_output"));
    expect(result.current.draft.params).toEqual({ graph: { mode: "version", number: 4 } });
  });

  it("keeps a picked model in the draft with the other parameters", async () => {
    installParamsApi({ models: [projectModel(), projectModel({ id: "m2", name: "Sorter", task: "classification" })] });
    const { result } = renderParams({ scope: "all" });
    await waitFor(() => expect(result.current.models).toHaveLength(2));
    act(() => result.current.setModel("m2"));
    expect(result.current.draft.params).toEqual({ scope: "all", model_id: "m2" });
    expect(result.current.model?.task).toBe("classification");
  });

  it.each([
    ["switches to the latest item graph once a version is saved after Edit as graph", [versionSummary(1)], { mode: "version", number: null }],
    ["drops the mark of a copy discarded unsaved", [], { mode: "implicit" }],
  ])("%s", async (_name, graphs, graph) => {
    writeSwitch(localStorage, "demo", { blockId: "predict_1", after: null });
    installParamsApi({ graphs, documents: { 1: WITH_OUTPUT } });
    const { result } = renderParams({ model_id: "m1" });
    await waitFor(() => expect(readSwitch(localStorage, "demo")).toBeNull());
    expect(result.current.values.graph).toEqual(graph);
  });
});
