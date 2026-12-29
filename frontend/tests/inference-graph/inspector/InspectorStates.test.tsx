import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { currentEditor, installInspectorApi, renderInspector } from "../../helpers/inspector";
import { edge, node, workflowDocument } from "../../helpers/workflow";

const doc = workflowDocument(
  [node("d", "detect@1", { class_set: [] }), node("n", "nms@1", { ui: { label: "Merge" } }), node("x", "ocr@1", { params: { lang: "en" } })],
  [edge("d", "n")],
);

describe("InspectorStates", () => {
  it.each([
    [3, "Version 3"],
    [0, "Not saved yet"],
  ])("summarizes the workflow when nothing is selected (version %s)", (version, label) => {
    installInspectorApi();
    renderInspector(doc, { nodes: [], version });
    expect(screen.getByText("3 blocks · 1 model block")).toBeInTheDocument();
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText("Select a block to change it.")).toBeInTheDocument();
  });

  it("lists several selected blocks, each selecting only itself, with Tidy up selection and Delete", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    const spread = workflowDocument(
      [node("d", "detect@1", { class_set: [], ui: { x: 0, y: 900 } }), node("n", "nms@1", { ui: { label: "Merge", x: 2000, y: 0 } })],
      [edge("d", "n")],
    );
    renderInspector(spread, { nodes: ["d", "n"] });
    expect(screen.getByRole("heading", { name: "2 blocks selected" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Tidy up selection" }));
    expect(currentEditor().undoAction?.kind).toBe("move");
    await user.click(screen.getByRole("button", { name: "Merge" }));
    expect([...currentEditor().selection.nodes]).toEqual(["n"]);
  });

  it("deletes the selected blocks", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(doc, { nodes: ["d", "n"] });
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(currentEditor().document.nodes.map((entry) => entry.id)).toEqual(["x"]);
  });

  it("shows a connection with its path and disconnects it", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(doc, { nodes: [], edges: ["d-n"] });
    expect(screen.getByRole("heading", { name: "Connection" })).toBeInTheDocument();
    expect(screen.getByText(/Detect.*→.*Merge/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Disconnect" }));
    expect(currentEditor().document.edges).toEqual([]);
    expect(currentEditor().selection.edges.size).toBe(0);
  });

  it("shows an unknown block's raw params and how to go on", () => {
    installInspectorApi();
    renderInspector(doc, { nodes: ["x"] });
    expect(screen.getByRole("heading", { name: "Unknown block: ocr@1" })).toBeInTheDocument();
    expect(screen.getByText("lang")).toBeInTheDocument();
    expect(screen.getByText("Remove this block to edit the workflow.")).toBeInTheDocument();
  });

  it("offers no actions while read-only", () => {
    installInspectorApi();
    renderInspector(doc, { nodes: ["d", "n"], readOnly: true });
    expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
    act(() => currentEditor().setSelection({ nodes: new Set(), edges: new Set(["d-n"]) }));
    expect(screen.queryByRole("button", { name: "Disconnect" })).not.toBeInTheDocument();
  });
});
