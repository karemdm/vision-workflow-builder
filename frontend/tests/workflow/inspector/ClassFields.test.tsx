import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { catalogClass, currentEditor, installInspectorApi, renderInspector } from "../../helpers/inspector";
import { edge, node, workflowDocument } from "../../helpers/workflow";

const CLASSES = [catalogClass("c1", "car", 0), catalogClass("c2", "truck", 1), catalogClass("c3", "bus", 2), catalogClass("c4", "bike", 3)];
const params = () => currentEditor().document.nodes[0]?.params;

describe("ClassFields", () => {
  it("lists a Detect block's classes read-only, in order, by name", async () => {
    installInspectorApi({ classes: CLASSES });
    renderInspector(workflowDocument([node("d", "detect@1", { class_set: ["c2", "c1"] })]));
    const truck = await screen.findByText("truck");
    expect(within(truck.closest("ol") ?? document.body).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["truck", "car"]);
    expect(screen.getByText("Classes of this block (2)")).toBeInTheDocument();
  });

  it("says when the class set is empty", () => {
    installInspectorApi();
    renderInspector(workflowDocument([node("d", "detect@1", { class_set: [] })]));
    expect(screen.getByText("No classes yet. Add the classes this model finds.")).toBeInTheDocument();
  });

  it("keeps every class until Only these, and never stores an empty list", async () => {
    installInspectorApi({ classes: CLASSES });
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("d", "detect@1", { class_set: ["c1", "c2"] })]));
    expect(screen.getByRole("radio", { name: "All classes of this block" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Only these" }));
    expect(params()).toEqual({});
    expect(screen.getByRole("group", { name: /Classes to keep/ })).toHaveAccessibleDescription(/Tick at least one class, or choose All\./);
    await user.click(await screen.findByRole("checkbox", { name: "truck" }));
    expect(params()).toEqual({ classes: ["c2"] });
    await user.click(screen.getByRole("checkbox", { name: "truck" }));
    expect(params()).toEqual({ classes: ["c2"] });
    await user.click(screen.getByRole("radio", { name: "All classes of this block" }));
    expect(params()).toEqual({});
  });

  it("strikes through a kept class that left the class set, with Remove", async () => {
    installInspectorApi({ classes: CLASSES });
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("d", "detect@1", { class_set: ["c1"], params: { classes: ["c1", "c3"] } })]));
    expect(screen.getByText("Not in this block's classes any more.")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Remove bus" }));
    expect(params()).toEqual({ classes: ["c1"] });
  });

  it("offers the classes that reach a filter, and lists the others as not found upstream", async () => {
    installInspectorApi({ classes: CLASSES });
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("f", "class_filter@1"), node("d", "detect@1", { class_set: ["c2", "c1"] })], [edge("d", "f")]));
    const car = await screen.findByRole("checkbox", { name: "car" });
    expect(screen.getAllByRole("checkbox").map((box) => box.getAttribute("aria-label") ?? box.parentElement?.textContent)).toEqual(["car", "truck"]);
    await user.click(car);
    expect(params()).toEqual({ classes: ["c1"] });
    await user.click(screen.getByRole("button", { name: "Show the others (2)" }));
    expect(screen.getByRole("checkbox", { name: "bus — Not found by the blocks before this one" })).toBeDisabled();
  });

  it("asks for a block that finds classes when nothing upstream does, with Show port", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("c", "condition@1")]));
    expect(screen.getByText(/Connect a block that finds classes first/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show port" }));
    expect(screen.getByRole("tab", { name: "Ports" })).toHaveAttribute("aria-selected", "true");
  });

  it("filters a long list and selects all or none", async () => {
    const many = Array.from({ length: 9 }, (_, index) => catalogClass(`k${index}`, `class ${index}`, index));
    installInspectorApi({ classes: many });
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("f", "class_filter@1"), node("d", "detect@1", { class_set: many.map((entry) => entry.id) })], [edge("d", "f")]));
    await user.type(await screen.findByRole("searchbox", { name: "Filter classes" }), "8");
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Select all" }));
    expect(params()?.classes).toHaveLength(9);
    await user.click(screen.getByRole("button", { name: "Clear" }));
    expect(params()).toEqual({});
  });

  it("shows the chosen classes as a list while read-only", async () => {
    installInspectorApi({ classes: CLASSES });
    renderInspector(workflowDocument([node("f", "class_filter@1", { params: { classes: ["c3"] } })]), { readOnly: true });
    expect(await screen.findByText("bus")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });
});
