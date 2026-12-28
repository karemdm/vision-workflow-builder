import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { currentEditor, installInspectorApi, model, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const detect = (params: Record<string, unknown> = {}) => workflowDocument([node("d", "detect@1", { params, class_set: [] })]);
const PEOPLE = model({ id: "m2", name: "yolo-people", version: "9f8e7d6c5b4a", class_names: ["person"], head: "end_to_end", input_width: 320, input_height: 320 });

describe("ModelPicker", () => {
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

