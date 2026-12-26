import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { envelope } from "../../helpers/data";
import { catalogClass, currentEditor, installInspectorApi, model, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const detect = (params: Record<string, unknown> = {}) => workflowDocument([node("d", "detect@1", { params, class_set: [] })]);
const PEOPLE = model({ id: "m2", name: "yolo-people", version: "9f8e7d6c5b4a", class_names: ["person"], head: "end_to_end", input_width: 320, input_height: 320 });

describe("ModelSlot picker", () => {
  it("opens the picker with the facts of each model, and commits the chosen one with its summary and link", async () => {
    installInspectorApi({ models: [model(), PEOPLE], classes: [catalogClass("c1", "person")] });
    const user = userEvent.setup();
    renderInspector(detect());
    const button = await screen.findByRole("button", { name: "Model: none chosen" });
    expect(button).toHaveTextContent("Choose a model…");
    await user.click(button);
    expect(screen.getByRole("combobox", { name: "Search models" })).toHaveFocus();
    const people = await screen.findByRole("option", { name: "yolo-people" });
    expect(people).toHaveAccessibleDescription("1 class, 320 by 320, 2 kB, NMS in model, 1 of 1 match this project");
    expect(within(people).getByText("1 class · 320×320")).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "yolo-cars" })).toHaveTextContent("car, truck");
    expect(screen.getByRole("link", { name: "Import a model" })).toHaveAttribute("href", "/p/demo/models?tab=import");
    await user.click(people);
    expect(currentEditor().document.nodes[0]?.params).toEqual({ model_id: "m2" });
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Model: yolo-people" })).toHaveFocus();
    expect(screen.getByText("1 class · 320×320")).toBeInTheDocument();
    expect(screen.getByText("NMS in model")).toBeInTheDocument();
    expect(screen.getByText(/^sha 9f8e7d6 · imported/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open in Models" })).toHaveAttribute("href", "/p/demo/models/m2");
  });

  it("moves with the arrows, Home and End, chooses with Enter, and closes with Esc without a change", async () => {
    installInspectorApi({ models: [model(), PEOPLE, model({ id: "m3", name: "zeta" })] });
    const user = userEvent.setup();
    renderInspector(detect({ model_id: "m1" }));
    await user.click(await screen.findByRole("button", { name: "Model: yolo-cars" }));
    const search = screen.getByRole("combobox", { name: "Search models" });
    expect(await screen.findByRole("option", { name: "yolo-cars" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{ArrowDown}");
    expect(search).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "yolo-people" }).id);
    await user.keyboard("{End}");
    expect(search).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "zeta" }).id);
    await user.keyboard("{Home}{ArrowUp}");
    expect(search).toHaveAttribute("aria-activedescendant", screen.getByRole("option", { name: "yolo-cars" }).id);
    await user.keyboard("{Escape}");
    expect(screen.getByRole("button", { name: "Model: yolo-cars" })).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    await user.keyboard("{ArrowDown}{Enter}");
    expect(currentEditor().document.nodes[0]?.params).toEqual({ model_id: "m2" });
  });

  it("choosing the current model again changes nothing, and Tab closes the popover", async () => {
    installInspectorApi({ models: [model()] });
    const user = userEvent.setup();
    renderInspector(detect({ model_id: "m1" }));
    await user.click(await screen.findByRole("button", { name: "Model: yolo-cars" }));
    await user.keyboard("{ArrowDown}{Enter}");
    expect(currentEditor().undoAction).toBeUndefined();
    await user.click(screen.getByRole("button", { name: "Model: yolo-cars" }));
    await user.tab();
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  });

  it("searches on the server, announces the count, says when nothing matches, and tells same names apart", async () => {
    installInspectorApi({ models: [model(), model({ id: "m4", version: "abcdef1234" }), PEOPLE] });
    const user = userEvent.setup();
    renderInspector(detect());
    await user.click(await screen.findByRole("button", { name: "Model: none chosen" }));
    expect(await screen.findByRole("option", { name: "yolo-cars (sha 1a2b3c4)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "yolo-cars (sha abcdef1)" })).toBeInTheDocument();
    await user.type(screen.getByRole("combobox"), "people");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(1));
    expect(await screen.findByText("1 model")).toHaveAttribute("role", "status");
    await user.type(screen.getByRole("combobox"), "x");
    expect(await screen.findByText("No model matches “peoplex”.")).toBeInTheDocument();
  });

  it("loads the next page when the arrows reach the end of the loaded models", async () => {
    const many = Array.from({ length: 51 }, (_, index) => model({ id: `k${index}`, name: `model ${String(index).padStart(2, "0")}` }));
    installInspectorApi({ models: many });
    const user = userEvent.setup();
    renderInspector(detect());
    await user.click(await screen.findByRole("button", { name: "Model: none chosen" }));
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(50));
    await user.keyboard("{End}");
    await waitFor(() => expect(screen.getAllByRole("option")).toHaveLength(51));
  });

});

describe("ModelSlot states", () => {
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
