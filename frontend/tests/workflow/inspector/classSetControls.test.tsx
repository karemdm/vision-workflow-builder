import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { catalogClass, currentEditor, installInspectorApi, model, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const CLASSES = [catalogClass("c1", "car", 0), catalogClass("c2", "person", 1), catalogClass("c3", "vehicle", 2)];
const VEHICLES = model({ class_names: ["car", "person", "bicycle"] });
const classSet = () => currentEditor().document.nodes[0]?.class_set;
const detect = (classes: (string | null)[], params: Record<string, unknown> = { model_id: "m1" }) => workflowDocument([node("d", "detect@1", { params, class_set: classes })]);

describe("classSetControls", () => {
  it("fills an empty class set by name with the model, as one undo step", async () => {
    installInspectorApi({ models: [VEHICLES], classes: CLASSES });
    const user = userEvent.setup();
    renderInspector(detect([], {}));
    await user.click(await screen.findByRole("button", { name: "Model: none chosen" }));
    await user.click(await screen.findByRole("option", { name: "yolo-cars" }));
    expect(classSet()).toEqual(["c1", "c2"]);
    expect(currentEditor().document.nodes[0]?.params).toEqual({ model_id: "m1" });
    act(() => currentEditor().undo());
    expect(classSet()).toEqual([]);
    expect(currentEditor().document.nodes[0]?.params).toEqual({});
  });

  it("keeps a class set made for another model and says so, until Match by name", async () => {
    const other = model({ id: "m2", name: "zeta", class_names: ["person", "car"] });
    installInspectorApi({ models: [VEHICLES, other], classes: CLASSES });
    const user = userEvent.setup();
    renderInspector(detect(["c3", "c2"]));
    await user.click(await screen.findByRole("button", { name: "Model: yolo-cars" }));
    await user.click(await screen.findByRole("option", { name: "zeta" }));
    expect(classSet()).toEqual(["c3", "c2"]);
    expect(await screen.findByRole("note")).toHaveTextContent("These classes were set for another model. Check them, or match them by name.");
    await user.click(screen.getByRole("button", { name: "Match by name" }));
    expect(screen.getByText("Replace 2 classes you chose by hand?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Keep mine" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: "Replace" }));
    expect(classSet()).toEqual(["c2", "c1"]);
    expect(currentEditor().undoAction?.kind).toBe("matchAll");
    expect(currentEditor().announcement).toBe("2 of 2 classes matched by name.");
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Match by name" })).not.toBeInTheDocument();
  });

});
