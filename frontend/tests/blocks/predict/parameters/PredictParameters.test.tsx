import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { PredictParameters, PredictParametersNote } from "../../../../src/blocks/predict/parameters/PredictParameters";
import { requests } from "../../../helpers/api";
import { pipelineBlock } from "../../../helpers/pipeline";
import { versionSummary, WITH_OUTPUT } from "../../../helpers/predict";
import { installParamsApi, type ParamsAnswers } from "../../../helpers/predictParams";
import { envelope } from "../../../helpers/projects";
import { renderInRouter, renderWithProviders } from "../../../helpers/render";
import { projectModel } from "../../../helpers/settings";
import { stubScreen } from "../../../helpers/workflow";

/** Opens the tab of block predict_1 over canvas v3. */
function visit(answers: ParamsAnswers = {}) {
  installParamsApi(answers);
  return renderInRouter(<PredictParameters manifest={pipelineBlock("predict")} projectId="demo" blockId="predict_1" />);
}

/** The run requests sent so far. */
function runRequests() {
  return requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/pipeline/runs"));
}

/** The Run button, once the tab has loaded. */
function runButton(name: string | RegExp = /run block/i) {
  return screen.findByRole("button", { name });
}

describe("PredictParameters", () => {
  it("runs the saved block without saving again when nothing changed", async () => {
    visit({ params: { model_id: "m1", graph: { mode: "implicit" } } });
    await userEvent.click(await runButton("Run block"));
    await waitFor(() => expect(runRequests()[0]?.body).toMatchObject({ version_number: 3, scope: "block", root_block_id: "predict_1" }));
    expect(requests.some((request) => request.method === "POST" && request.url.pathname.endsWith("/pipeline/versions"))).toBe(false);
  });

  it("saves the preselected model as a new canvas version, then runs it", async () => {
    visit();
    const button = await runButton("Save and run block");
    expect(screen.getByRole("note")).toHaveTextContent("These changes are in the canvas draft.");
    await userEvent.click(button);
    expect(await screen.findByText("Saved as canvas v4 before running.")).toBeInTheDocument();
    const saved = requests.find((request) => request.method === "POST" && request.url.pathname.endsWith("/pipeline/versions"));
    expect(saved?.body).toMatchObject({ document: { nodes: [{}, { id: "predict_1", params: { model_id: "m1" } }] } });
    await waitFor(() => expect(runRequests()[0]?.body).toMatchObject({ version_number: 4, root_block_id: "predict_1" }));
  });

  it.each<[string, ParamsAnswers, string]>([
    ["no model", { models: [] }, "Pick a model first."],
    ["a zero-shot model", { params: { model_id: "z1" }, models: [projectModel({ id: "z1", task: "zero_shot_detection" })] }, "runs only through the prediction steps"],
    ["no class in common", { params: { model_id: "m1" }, models: [projectModel({ class_names: ["dog"] })] }, "None of the model's classes match"],
    ["a model the project no longer has", { params: { model_id: "gone" } }, "The chosen model is no longer in this project."],
    ["an item graph with no saved version", { params: { graph: { mode: "version", number: null } } }, "The prediction steps have no saved version yet."],
  ])("blocks Run block with %s and says why", async (_case, answers, reason) => {
    visit(answers);
    const button = await runButton();
    await waitFor(() => expect(button).toBeDisabled());
    expect(button).toHaveAccessibleDescription(expect.stringContaining(reason) as string);
  });

  it("says why the server refused the run, and dismisses the reason", async () => {
    visit({ params: { model_id: "m1" }, run: () => envelope(409, "predict_no_class_match", { block_id: "predict_1" }) });
    await userEvent.click(await runButton("Run block"));
    expect(await screen.findByRole("alert")).toHaveTextContent("None of the model's classes match this project's classes.");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("changes nothing on an archived project", async () => {
    visit({ archived: true });
    expect(await screen.findByText("This project is archived, so its parameters cannot change.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Model" })).toBeDisabled());
    expect(screen.queryByRole("button", { name: /run block/i })).not.toBeInTheDocument();
    expect(localStorage.getItem("vwb.pipelineDraft.demo")).toBeNull();
  });
});

describe("PredictParameters on a phone", () => {
  it.each<[string, ParamsAnswers, string[]]>([
    ["the picked model and its steps", { params: { model_id: "m1", graph: { mode: "implicit" } } }, ["Detector · Detection", "Only the picked model (Detector)", "Input", "Detect", "Output"]],
    ["no model yet", { models: [] }, ["No model picked", "Only the picked model"]],
    ["a model the project no longer has", { params: { model_id: "gone" } }, ["Missing model (gone)"]],
  ])("shows %s without inputs and writes nothing", async (_case, answers, texts) => {
    stubScreen("phone");
    visit(answers);
    expect(await screen.findByRole("note")).toHaveTextContent("Open on a larger screen to change these parameters.");
    for (const text of texts) {
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit as graph" })).not.toBeInTheDocument();
    expect(localStorage.getItem("vwb.pipelineDraft.demo")).toBeNull();
  });

  it("shows the item graph version and its steps", async () => {
    stubScreen("phone");
    visit({ params: { model_id: "m1", graph: { mode: "version", number: null } }, graphs: [versionSummary(2)], documents: { 2: WITH_OUTPUT } });
    expect(await screen.findByText("Item graph (prediction steps)")).toBeInTheDocument();
    expect(await screen.findByText(/^Version 2 \(latest\)/)).toBeInTheDocument();
    expect(await screen.findByRole("list", { name: "Steps of this version in run order" })).toBeInTheDocument();
  });
});

describe("PredictParametersNote", () => {
  it("says the Parameters tab holds the form", () => {
    renderWithProviders(<PredictParametersNote />);
    expect(screen.getByText("The parameters of this block are on its Parameters tab.")).toBeInTheDocument();
  });
});
