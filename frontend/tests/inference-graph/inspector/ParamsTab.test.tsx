import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { currentEditor, installInspectorApi, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

describe("ParamsTab", () => {
  it("says a block without settings has none, with its help", () => {
    installInspectorApi();
    renderInspector(workflowDocument([node("i", "input@1")]));
    expect(screen.getByText("This block has no settings.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "More block actions" })).not.toBeInTheDocument();
  });

  it("puts advanced settings in a disclosure that counts them and the changed ones", () => {
    installInspectorApi();
    const { unmount } = renderInspector(workflowDocument([node("d", "detect@1", { class_set: [] })]));
    expect(screen.getByText("Advanced (2)", { selector: "summary" })).toBeInTheDocument();
    unmount();
    renderInspector(workflowDocument([node("d", "detect@1", { class_set: [], params: { max_detections: 5 } })]));
    expect(screen.getByText("Advanced (2 · 1 changed)", { selector: "summary" })).toBeInTheDocument();
  });

  it("resets every param from the More menu as one step, and announces it", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("n", "nms@1", { params: { iou_threshold: 0.3, class_agnostic: true } })]));
    await user.click(screen.getByRole("button", { name: "More block actions" }));
    await user.click(screen.getByRole("menuitem", { name: "Reset all to default" }));
    expect(currentEditor().document.nodes[0]?.params).toEqual({});
    expect(currentEditor().undoAction?.kind).toBe("resetAll");
    expect(currentEditor().announcement).toBe("reset all params on NMS");
  });

  it("disables Reset all when nothing is stored", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("n", "nms@1")]));
    await user.click(screen.getByRole("button", { name: "More block actions" }));
    expect(screen.getByRole("menuitem", { name: "Reset all to default" })).toBeDisabled();
  });

  it("lists the issues no field shows, with their count, never in the engine's own words", () => {
    installInspectorApi();
    renderInspector(workflowDocument([node("n", "nms@1")]), {
      issues: [
        { code: "workflow_brand_new", message: "odd thing", node_id: "n" },
        { code: "workflow_duplicate_connection", message: "twice", node_id: "n", port: "detections" },
      ],
    });
    expect(screen.getByRole("region", { name: "2 problems in this block" })).toBeInTheDocument();
    expect(screen.getByText("NMS: this block has a problem (workflow_brand_new).")).toBeInTheDocument();
    expect(screen.queryByText(/odd thing/)).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Show me" })).toHaveLength(1);
  });

  it("says edits wait for the draft banner and goes to it", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    const restore = document.createElement("div");
    restore.className = "wf-banner__actions";
    restore.append(document.createElement("button"));
    document.body.append(restore);
    renderInspector(workflowDocument([node("n", "nms@1")]), { lock: "draft" });
    expect(screen.getByRole("note")).toHaveTextContent("Restore or discard your unsaved changes before editing.");
    expect(screen.queryByRole("button", { name: "More block actions" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Go to the banner" }));
    expect(restore.firstElementChild).toHaveFocus();
    restore.remove();
  });
});
