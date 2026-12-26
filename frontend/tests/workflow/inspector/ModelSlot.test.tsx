import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { envelope } from "../../helpers/data";
import { currentEditor, installInspectorApi, model, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const detect = (params: Record<string, unknown> = {}) => workflowDocument([node("d", "detect@1", { params, class_set: [] })]);

describe("ModelSlot", () => {
  it("lists the models by name and size, and commits the chosen one with its summary and link", async () => {
    installInspectorApi({ models: [model(), model({ id: "m2", name: "yolo-people", class_names: ["person"] })] });
    const user = userEvent.setup();
    renderInspector(detect());
    const select = await screen.findByRole("combobox", { name: "Model" });
    expect(screen.getByRole("option", { name: "Choose a model…" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: /^yolo-cars · 2 kB$/i })).toBeInTheDocument();
    await user.selectOptions(select, "m2");
    expect(currentEditor().document.nodes[0]?.params).toEqual({ model_id: "m2" });
    expect(screen.getByText(/^1 class · imported/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open in Models" })).toHaveAttribute("href", expect.stringContaining("/p/demo/"));
  });

  it("marks a model that is no longer in Models", async () => {
    installInspectorApi({ models: [model()] });
    renderInspector(detect({ model_id: "gone" }));
    const select = await screen.findByRole("combobox", { name: /^Model/ });
    expect(screen.getByRole("option", { name: "Missing model (gone)" })).toBeDisabled();
    expect(select).toHaveAttribute("aria-invalid", "true");
    expect(select).toHaveAccessibleDescription(/This model is no longer in Models\. Choose another\./);
  });

  it("points to Models when none is imported", async () => {
    installInspectorApi({ models: [] });
    renderInspector(detect());
    expect(await screen.findByText(/No model yet\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Models" })).toBeInTheDocument();
  });

  it("shows the chosen model read-only when the list fails, with Try again", async () => {
    installInspectorApi({ models: envelope(403, "forbidden") });
    renderInspector(detect({ model_id: "m1" }));
    expect(await screen.findByText(/Could not load the models\./)).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /^Model/ })).toHaveValue("m1");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("shows the model name read-only while edits are refused", async () => {
    installInspectorApi({ models: [model()] });
    renderInspector(detect({ model_id: "m1" }), { readOnly: true });
    expect(await screen.findByDisplayValue("yolo-cars")).toHaveAttribute("readonly");
  });
});
