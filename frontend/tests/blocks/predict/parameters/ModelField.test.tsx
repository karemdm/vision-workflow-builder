import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ModelField, type ModelFieldProps } from "../../../../src/blocks/predict/parameters/ModelField";
import { requests } from "../../../helpers/api";
import { catalogClass, model } from "../../../helpers/inspector";
import { installParamsApi } from "../../../helpers/predictParams";
import { renderWithProviders } from "../../../helpers/render";
import { projectModel } from "../../../helpers/settings";

const MODELS = [projectModel(), projectModel({ id: "m2", name: "Sorter", task: "classification" })];

/** Renders the field with the two project models and the class "car"; override what the test is about. */
function renderField(overrides: Partial<ModelFieldProps> = {}) {
  const props: ModelFieldProps = {
    projectId: "demo",
    models: MODELS,
    failed: false,
    onRetry: vi.fn(),
    value: "m1",
    classes: [catalogClass("c1", "car")],
    onChange: vi.fn(),
    disabled: false,
    ...overrides,
  };
  renderWithProviders(<ModelField {...props} />);
  return props;
}

describe("ModelField", () => {
  it("lists the project's models with their task, and how many classes of the picked one match", async () => {
    const props = renderField();
    const select = screen.getByRole("combobox", { name: "Model" });
    expect(within(select).getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Choose a model…",
      "Detector · Detection",
      "Sorter · Classification",
    ]);
    expect(screen.getByText("1 of 2 classes match this project")).toBeInTheDocument();
    await userEvent.selectOptions(select, "m2");
    expect(props.onChange).toHaveBeenCalledWith("m2");
  });

  it("keeps a picked model the project no longer has, and says when the project has none", () => {
    renderField({ models: [], value: "gone" });
    expect(screen.getByRole("option", { name: "This project has no model yet" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Model" })).toHaveDisplayValue("Missing model (gone)");
  });

  it("offers a retry when the models could not be loaded", async () => {
    const props = renderField({ failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the models of this project.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(props.onRetry).toHaveBeenCalled();
  });

  it("adds a workspace model to the project and picks it", async () => {
    installParamsApi({ workspace: [model({ id: "w1", name: "yolo-cars" })] });
    const props = renderField();
    const toggle = screen.getByRole("button", { name: "Add a model from this workspace" });
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    await userEvent.click(await screen.findByRole("button", { name: "Add yolo-cars to this project" }));
    expect(await screen.findByText("yolo-cars added to this project.")).toBeInTheDocument();
    expect(requests.some((request) => request.method === "PUT" && request.url.pathname === "/api/v1/projects/demo/models/w1")).toBe(true);
    expect(props.onChange).toHaveBeenCalledWith("w1");
    expect(screen.queryByRole("heading", { name: "Models in this workspace" })).not.toBeInTheDocument();
  });

  it("imports a model file into the project and picks it", async () => {
    installParamsApi();
    const props = renderField();
    await userEvent.click(screen.getByRole("button", { name: "Import a model" }));
    await userEvent.type(screen.getByLabelText(/Path of the/), "C:\\m.onnx{Enter}");
    await vi.waitFor(() => expect(props.onChange).toHaveBeenCalledWith("m9"));
    expect(requests.some((request) => request.method === "POST" && request.url.pathname === "/api/v1/models/import")).toBe(true);
    expect(screen.queryByLabelText(/Path of the/)).not.toBeInTheDocument();
  });

  it("offers no way to add a model when the project cannot change", () => {
    renderField({ disabled: true });
    expect(screen.getByRole("combobox", { name: "Model" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Import a model" })).not.toBeInTheDocument();
  });
});
