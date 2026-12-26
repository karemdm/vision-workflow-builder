import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { catalogClass, currentEditor, installInspectorApi, model, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const CLASSES = [catalogClass("c1", "car", 0), catalogClass("c2", "person", 1), catalogClass("c3", "vehicle", 2)];
const VEHICLES = model({ class_names: ["car", "person", "bicycle"] });
const classSet = () => currentEditor().document.nodes[0]?.class_set;
const detect = (classes: (string | null)[], params: Record<string, unknown> = { model_id: "m1" }) => workflowDocument([node("d", "detect@1", { params, class_set: classes })]);
const select = (modelClass: string, row: number) => screen.getByRole("combobox", { name: `Project class for ${modelClass}, row ${row}` });

describe("MappingTable", () => {
  it("shows one row per model class with the status, and maps a row as one undo step", async () => {
    installInspectorApi({ models: [VEHICLES], classes: CLASSES });
    const user = userEvent.setup();
    renderInspector(detect(["c3", "c2"]));
    const table = await screen.findByRole("table", { name: "Classes of this block" });
    expect(within(table).getAllByRole("columnheader").map((cell) => cell.textContent)).toEqual(["#", "Model class", "Project class"]);
    expect(screen.getByText("2 of 3 mapped · 1 not used")).toBeInTheDocument();
    const bicycle = select("bicycle", 3);
    expect(bicycle).toHaveValue("");
    expect(bicycle).toHaveAccessibleDescription(/model index 2/);
    expect(within(bicycle).getByRole("option", { name: "vehicle (row 1)" })).toBeDisabled();
    await user.selectOptions(bicycle, "c1");
    expect(classSet()).toEqual(["c3", "c2", "c1"]);
    expect(currentEditor().undoAction).toMatchObject({ kind: "mapOne", values: { modelClass: "bicycle" } });
    expect(screen.getByText("3 of 3 mapped")).toBeInTheDocument();
    await user.selectOptions(select("car", 1), "");
    expect(classSet()).toEqual([null, "c2", "c1"]);
    act(() => currentEditor().undo());
    expect(classSet()).toEqual(["c3", "c2", "c1"]);
  });

  it("filters a long table by either name and keeps only the rows without a class", async () => {
    const names = Array.from({ length: 9 }, (_, index) => `kind ${index}`);
    installInspectorApi({ models: [model({ class_names: names })], classes: CLASSES });
    const user = userEvent.setup();
    renderInspector(detect(["c3"]));
    await user.type(await screen.findByRole("searchbox", { name: "Filter classes" }), "vehic");
    expect(screen.getAllByRole("combobox", { name: /^Project class for/ })).toHaveLength(1);
    await user.clear(screen.getByRole("searchbox"));
    await user.click(screen.getByRole("checkbox", { name: "Only rows without a class" }));
    expect(screen.getAllByRole("combobox", { name: /^Project class for/ })).toHaveLength(8);
  });

  it("shows the project classes as text, with no buttons, while edits are refused", async () => {
    installInspectorApi({ models: [VEHICLES], classes: CLASSES });
    renderInspector(detect(["c3"]), { readOnly: true });
    const table = await screen.findByRole("table");
    expect(within(table).getByText("vehicle")).toBeInTheDocument();
    expect(within(table).getAllByText("Not used")).toHaveLength(2);
    expect(within(table).queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Match by name" })).not.toBeInTheDocument();
  });

  it("strikes through entries past the model's classes, with the mismatch note and Remove", async () => {
    installInspectorApi({ models: [model({ class_names: ["car"] })], classes: CLASSES });
    const user = userEvent.setup();
    renderInspector(detect(["c1", null, "c3"]));
    expect(await screen.findByText("The model has no class 3.")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent("These classes were set for another model.");
    await user.click(screen.getByRole("button", { name: "Remove row 3" }));
    expect(classSet()).toEqual(["c1"]);
    expect(currentEditor().undoAction?.kind).toBe("unmapRow");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });
});

