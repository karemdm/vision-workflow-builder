import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { WhatRuns, type WhatRunsProps } from "../../../../src/blocks/predict/parameters/WhatRuns";
import { readSwitch } from "../../../../src/blocks/predict/parameters/editAsGraph";
import { draftKey } from "../../../../src/inference-graph/workflowDraft";
import { requests } from "../../../helpers/api";
import { envelope } from "../../../helpers/data";
import { versionSummary, WITH_OUTPUT } from "../../../helpers/predict";
import { IMPLICIT_GRAPH, installParamsApi, type ParamsAnswers } from "../../../helpers/predictParams";
import { renderInRouter } from "../../../helpers/render";
import { projectModel } from "../../../helpers/settings";
import { stubScreen } from "../../../helpers/workflow";

/** Renders the field with a picked detector over the implicit graph; override what the test is about. */
function renderField(overrides: Partial<WhatRunsProps> = {}, answers: ParamsAnswers = {}) {
  installParamsApi(answers);
  const props: WhatRunsProps = {
    projectId: "demo",
    blockId: "predict_1",
    graph: { mode: "implicit" },
    model: projectModel(),
    versions: [versionSummary(5), versionSummary(4)],
    versionNumber: null,
    path: null,
    onChange: vi.fn(),
    disabled: false,
    ...overrides,
  };
  const { router } = renderInRouter(<WhatRuns {...props} />, { path: "/p/demo/blocks/predict_1/parameters" });
  return { ...props, router };
}

/** Keeps an item graph draft with changes for project demo, as the editor writes it. */
function keepDraft(): void {
  localStorage.setItem(draftKey("demo"), JSON.stringify({ format: 1, base: 5, savedAt: "2026-12-24T10:00:00Z", document: WITH_OUTPUT }));
}

describe("WhatRuns", () => {
  it("shows the implicit graph of the picked model and copies it into the prediction steps", async () => {
    const { router } = renderField();
    expect(screen.getByRole("radio", { name: "Only the picked model (Detector)" })).toBeChecked();
    const steps = screen.getByRole("list", { name: "Steps of the picked model in run order" });
    expect(within(steps).getAllByRole("listitem").map((step) => step.textContent)).toEqual(["Input", "Detect", "Output"]);
    const edit = screen.getByRole("button", { name: "Edit as graph" });
    await waitFor(() => expect(edit).toBeEnabled());
    await userEvent.click(edit);
    expect(router.state.location.pathname).toBe("/p/demo/blocks/predict_1/graph");
    expect(router.state.location.state).toEqual({ seed: IMPLICIT_GRAPH.document });
    expect(readSwitch(localStorage, "demo")).toEqual({ blockId: "predict_1", after: 5 });
  });

  it("asks before an item graph draft with changes is replaced", async () => {
    keepDraft();
    const { router } = renderField({ versions: [] });
    const edit = screen.getByRole("button", { name: "Edit as graph" });
    await waitFor(() => expect(edit).toBeEnabled());
    await userEvent.click(edit);
    const asked = within(screen.getByRole("dialog", { name: "Replace the unsaved prediction steps?" }));
    expect(asked.getByRole("button", { name: "Replace" })).toHaveClass("btn--danger");
    expect(asked.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.click(asked.getByRole("button", { name: "Cancel" }));
    expect(localStorage.getItem(draftKey("demo"))).not.toBeNull();
    expect(router.state.location.pathname).toBe("/p/demo/blocks/predict_1/parameters");
    await userEvent.click(edit);
    await userEvent.click(within(screen.getByRole("dialog", { name: "Replace the unsaved prediction steps?" })).getByRole("button", { name: "Replace" }));
    expect(localStorage.getItem(draftKey("demo"))).toBeNull();
    expect(router.state.location.pathname).toBe("/p/demo/blocks/predict_1/graph");
    expect(readSwitch(localStorage, "demo")).toEqual({ blockId: "predict_1", after: null });
  });

  it("says the steps could not be loaded and loads them again on Try again", async () => {
    renderField({}, { implicit: envelope(400, "boom") });
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(document.querySelector(".data-field__hint")).toHaveTextContent("The steps of this model could not be loaded. Try again");
    expect(screen.queryByRole("button", { name: "Edit as graph" })).toBeNull();
    installParamsApi();
    await userEvent.click(retry);
    expect(await screen.findByRole("button", { name: "Edit as graph" })).toBeInTheDocument();
    expect(screen.queryByText("The steps of this model could not be loaded.", { exact: false })).not.toBeInTheDocument();
  });

  it("leaves a refusal the tab words to its hint", async () => {
    renderField({}, { implicit: envelope(422, "predict_no_class_match") });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Edit as graph" })).toBeNull());
    expect(document.querySelector(".data-field__hint")).toBeNull();
  });

  it("offers no Edit as graph on a phone and loads nothing for it", () => {
    stubScreen("phone");
    renderField();
    expect(screen.getByRole("list", { name: "Steps of the picked model in run order" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit as graph" })).not.toBeInTheDocument();
    expect(requests.some((request) => request.url.pathname.endsWith("/implicit-graph"))).toBe(false);
  });

  it("says a zero-shot model runs only through the prediction steps", () => {
    renderField({ model: projectModel({ task: "zero_shot_detection" }) });
    expect(screen.getByText("This model needs search texts, so it runs only through the prediction steps.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit as graph" })).not.toBeInTheDocument();
  });

  it("switches to the latest item graph version", async () => {
    const props = renderField({ model: undefined });
    expect(screen.getByRole("radio", { name: "Only the picked model" })).toBeChecked();
    await userEvent.click(screen.getByRole("radio", { name: "Item graph (prediction steps)" }));
    expect(props.onChange).toHaveBeenCalledWith({ mode: "version", number: null });
  });

  it("keeps an older version by its number and the newest as the latest", async () => {
    const props = renderField({ graph: { mode: "version", number: null }, versionNumber: 5 });
    const select = screen.getByRole("combobox", { name: "Version" });
    await userEvent.selectOptions(select, "4");
    expect(props.onChange).toHaveBeenLastCalledWith({ mode: "version", number: 4 });
    await userEvent.selectOptions(select, "5");
    expect(props.onChange).toHaveBeenLastCalledWith({ mode: "version", number: null });
  });

  it("links to the prediction steps when no version is saved yet", () => {
    renderField({ graph: { mode: "version", number: null }, versions: [] });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Edit graph" })).toHaveAttribute("href", "/p/demo/blocks/predict_1/graph");
  });
});
