import { fireEvent, renderHook, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConnectDialog, type ConnectTarget } from "../../src/workflow/ConnectDialog";
import { useGraphEditor } from "../../src/workflow/useGraphEditor";
import type { WorkflowDocument } from "../../src/workflow/workflowApi";
import { Providers, renderWithProviders } from "../helpers/render";
import { CATALOG, CHAIN, block, node, workflowDocument } from "../helpers/workflow";

/** An editor of a document, and the dialog opened from a port. */
function renderDialog(from: ConnectTarget | null, document: WorkflowDocument = CHAIN) {
  const hook = renderHook(() => useGraphEditor(document, CATALOG, false), { wrapper: Providers });
  const onClose = vi.fn();
  const view = renderWithProviders(<ConnectDialog from={from} editor={hook.result.current} onClose={onClose} />);
  return { hook, onClose, view };
}

describe("ConnectDialog", () => {
  it("lists the compatible ports, says what they replace, and connects", () => {
    const { hook, onClose } = renderDialog({ endpoint: { node: "f", port: "detections" }, side: "output" });
    const dialog = screen.getByRole("dialog", { name: "Connect detections (Class filter) to…" });
    const option = within(dialog).getByRole("button", { name: /NMS › detections \(detections\)/ });
    expect(option).toHaveTextContent("replaces Score and size filter › detections");
    // It opens on the first option; the port already feeds Score and size filter, so that one is not offered again.
    expect(option).toHaveFocus();
    expect(within(dialog).queryByRole("button", { name: /^Score and size filter › detections/ })).toBeNull();
    fireEvent.click(option);
    expect(hook.result.current.document.edges.map((entry) => entry.id)).toContain("f.detections-n.detections");
    expect(onClose).toHaveBeenCalled();
  });

  it("connects from an input, and disconnects its current connection", () => {
    const { hook } = renderDialog({ endpoint: { node: "s", port: "detections" }, side: "input" });
    expect(screen.getByRole("heading", { name: "Current connections" })).toBeVisible();
    const current = screen.getByRole("list", { name: "Current connections" });
    expect(current).toHaveTextContent("Class filter › detections");
    fireEvent.click(within(current).getByRole("button", { name: "Disconnect" }));
    expect(hook.result.current.document.edges.map((entry) => entry.id)).toEqual(["s-n"]);
  });

  it("shows the incompatible ports with their reason on request", () => {
    renderDialog({ endpoint: { node: "f", port: "detections" }, side: "output" });
    const toggle = screen.getByRole("button", { name: "Show the others (2)" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(screen.getAllByText("Needs boolean; this is detections.")).toHaveLength(2);
    expect(toggle).toHaveTextContent("Hide the others");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("says when no port of another block fits", () => {
    // A block with only an image output (named like a known block, so its title is translated).
    const image = block({ type: "class_filter", version: 2, inputs: [], outputs: [{ name: "image", kind: "image", required: true }] });
    const hook = renderHook(() => useGraphEditor(workflowDocument([node("i", "class_filter@2", { ui: { x: 0, y: 0 } }), node("n", "nms@1", { ui: { x: 400, y: 0 } })]), [...CATALOG, image], false), { wrapper: Providers });
    renderWithProviders(<ConnectDialog from={{ endpoint: { node: "i", port: "image" }, side: "output" }} editor={hook.result.current} onClose={vi.fn()} />);
    expect(screen.getByText("No port of another block fits this one.")).toBeInTheDocument();
  });

  it("renders nothing when closed", () => {
    renderDialog(null);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
