import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { envelope } from "../../helpers/data";
import { currentEditor, installInspectorApi, model, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const detect = (params: Record<string, unknown> = {}) => workflowDocument([node("d", "detect@1", { params, class_set: [] })]);
const PEOPLE = model({ id: "m2", name: "yolo-people", version: "9f8e7d6c5b4a", class_names: ["person"], head: "end_to_end", input_width: 320, input_height: 320 });

describe("ModelSlot", () => {
  it("commits the model chosen in the picker and shows its summary and link", async () => {
    installInspectorApi({ models: [model(), PEOPLE] });
    const user = userEvent.setup();
    renderInspector(detect());
    const button = await screen.findByRole("button", { name: "Model: none chosen" });
    expect(button).toHaveTextContent("Choose a model…");
    await user.click(button);
    expect(screen.getByRole("combobox", { name: "Search models" })).toHaveFocus();
    expect(screen.getByRole("link", { name: "Import a model" })).toHaveAttribute("href", "/p/demo/settings#models");
    await user.click(await screen.findByRole("option", { name: "yolo-people" }));
    expect(currentEditor().document.nodes[0]?.params).toEqual({ model_id: "m2" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Model: yolo-people" })).toHaveFocus();
    expect(screen.getByText("1 class · 320×320")).toBeInTheDocument();
    expect(screen.getByText("NMS in model")).toBeInTheDocument();
    expect(screen.getByText(/^sha 9f8e7d6 · imported/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open in the project's models" })).toHaveAttribute("href", "/p/demo/settings#models");
  });

  it("marks a model that is no longer in Models", async () => {
    installInspectorApi({ models: [model()] });
    renderInspector(detect({ model_id: "gone" }));
    const button = await screen.findByRole("button", { name: "Model: Missing model (gone)" });
    expect(button).toHaveAccessibleDescription(/This model is no longer in Models\. Choose another\./);
  });

  it("points to Models when none is imported", async () => {
    installInspectorApi({ models: [] });
    renderInspector(detect());
    expect(await screen.findByText(/No model yet\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the project's models" })).toBeInTheDocument();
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
