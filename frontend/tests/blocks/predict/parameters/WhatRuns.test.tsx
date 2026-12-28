import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { WhatRuns, type WhatRunsProps } from "../../../../src/blocks/predict/parameters/WhatRuns";
import { versionSummary } from "../../../helpers/predict";
import { renderInRouter } from "../../../helpers/render";
import { projectModel } from "../../../helpers/settings";

/** Renders the field with a picked detector over the implicit graph; override what the test is about. */
function renderField(overrides: Partial<WhatRunsProps> = {}) {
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
  renderInRouter(<WhatRuns {...props} />);
  return props;
}

describe("WhatRuns", () => {
  it("shows the implicit graph of the picked model and links to the prediction steps", () => {
    renderField();
    expect(screen.getByRole("radio", { name: "Only the picked model (Detector)" })).toBeChecked();
    const steps = screen.getByRole("list", { name: "Steps of the picked model in run order" });
    expect(within(steps).getAllByRole("listitem").map((step) => step.textContent)).toEqual(["Input", "Detect", "Output"]);
    expect(screen.getByRole("link", { name: "Edit as graph" })).toHaveAttribute("href", "/p/demo/blocks/predict_1/graph");
  });

  it("says a zero-shot model runs only through the prediction steps", () => {
    renderField({ model: projectModel({ task: "zero_shot_detection" }) });
    expect(screen.getByText("This model needs search texts, so it runs only through the prediction steps.")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Edit as graph" })).not.toBeInTheDocument();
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
