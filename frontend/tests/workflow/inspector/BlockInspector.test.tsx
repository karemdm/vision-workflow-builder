import { act, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { currentEditor, installInspectorApi, renderInspector } from "../../helpers/inspector";
import { node, workflowDocument } from "../../helpers/workflow";

const two = () => workflowDocument([node("n", "nms@1"), node("d", "detect@1", { class_set: [] })]);

describe("BlockInspector", () => {
  it("renames the block from its header as one undo step, and an empty name brings back the block name", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(two());
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.type(name, "Merge boxes{Enter}");
    expect(currentEditor().document.nodes[0]?.ui.label).toBe("Merge boxes");
    expect(currentEditor().undoAction?.kind).toBe("rename");
    expect(screen.getByRole("complementary", { name: "Block settings: Merge boxes" })).toBeInTheDocument();
    await user.clear(name);
    await user.tab();
    expect(currentEditor().document.nodes[0]?.ui).not.toHaveProperty("label");
  });

  it("shows the block's type and version, and closes with ✕ or Esc", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    const onClose = vi.fn();
    renderInspector(two(), { onClose });
    expect(screen.getByText(/· v1$/)).toBeInTheDocument();
    const close = screen.getByRole("button", { name: "Close block settings" });
    await user.click(close);
    close.focus();
    await user.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("moves between the tabs with the arrow keys", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(two());
    await user.click(screen.getByRole("tab", { name: "Params" }));
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Ports" })).toHaveFocus();
    expect(screen.getByRole("tabpanel")).toHaveTextContent("Inputs");
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Params" })).toHaveAttribute("aria-selected", "true");
  });

  it("brings back the block and field an undo changed, opening Advanced and flashing it", async () => {
    installInspectorApi();
    const user = userEvent.setup();
    renderInspector(two(), { nodes: ["d"] });
    await user.click(screen.getByText("Advanced (2)"));
    const most = screen.getByRole("textbox", { name: "Most detections per image" });
    await user.clear(most);
    await user.type(most, "50{Enter}");
    act(() => currentEditor().setSelection({ nodes: new Set(["n"]), edges: new Set() }));
    expect(screen.getByRole("complementary", { name: "Block settings: NMS" })).toBeInTheDocument();
    act(() => currentEditor().undo());
    expect([...currentEditor().selection.nodes]).toEqual(["d"]);
    const field = screen.getByRole("textbox", { name: "Most detections per image" });
    expect(field).toHaveValue("300");
    expect(field.closest(".wf-field")).toHaveClass("wf-field--flash");
  });

  it("focuses the first field when asked (Enter on the block), then ends the request", () => {
    installInspectorApi();
    const onFocused = vi.fn();
    renderInspector(two(), { focusNode: "n", onFocused });
    expect(screen.getByRole("textbox", { name: /Overlap limit/ })).toHaveFocus();
    expect(onFocused).toHaveBeenCalled();
  });
});
