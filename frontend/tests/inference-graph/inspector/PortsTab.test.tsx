import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { installInspectorApi, renderInspector } from "../../helpers/inspector";
import { edge, node, workflowDocument } from "../../helpers/workflow";

describe("PortsTab", () => {
  it("lists the inputs and outputs with what they connect to", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("n", "nms@1"), node("d", "detect@1", { class_set: [] })], [edge("d", "n")]));
    await user.click(screen.getByRole("tab", { name: "Ports" }));
    expect(screen.getByRole("heading", { name: "Inputs" })).toBeInTheDocument();
    expect(screen.getAllByText("detections (detections)")[0]?.nextSibling).toHaveTextContent(/from Detect/);
    expect(screen.getByText(/when not connected/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Outputs" })).toBeInTheDocument();
  });

  it("focuses the port Show me points to", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(workflowDocument([node("n", "nms@1")]), {
      issues: [{ code: "workflow_missing_input", message: "missing", node_id: "n", port: "detections" }],
    });
    await user.click(screen.getByRole("button", { name: "Show me" }));
    expect(screen.getByRole("tab", { name: "Ports" })).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toHaveAttribute("data-port", "detections");
  });
});
