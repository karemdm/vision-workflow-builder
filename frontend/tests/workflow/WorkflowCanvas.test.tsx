import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BLOCK_DRAG_TYPE } from "../../src/workflow/BlockPalette";
import { lastEditor, renderCanvas } from "../helpers/flow";

/** The canvas widget. */
const canvas = () => screen.getByRole("application", { name: "Workflow canvas" });

/** The zoom shown by the floating control. */
const zoomText = () => screen.getByRole("group", { name: "Zoom" }).querySelector(".wf-zoom__value")?.textContent;

describe("WorkflowCanvas", () => {
  it("is one named canvas widget with its connections and blocks in run order", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    expect(screen.getAllByRole("application")).toHaveLength(1);
    expect(canvas()).toHaveAttribute("aria-roledescription", "workflow canvas");
    expect(canvas()).toHaveAttribute("data-wf-region", "canvas");
    const order = screen.getAllByRole("group", { hidden: true }).flatMap((group) => group.getAttribute("aria-label") ?? []);
    // React Flow draws the (focusable) connections before the blocks.
    expect(order).toEqual([
      "Class filter › detections to Score and size filter › detections",
      "Score and size filter › detections to NMS › detections",
      "Class filter",
      "Score and size filter",
      "NMS",
      "Zoom",
    ]);
  });

  it("hides the React Flow attribution (credited in the app menu)", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    expect(document.querySelector(".react-flow__attribution")).toBeNull();
  });

  it("shows the keyboard help on its first focus only", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const help = screen.getByText(/Tab moves through the blocks/);
    expect(canvas()).toHaveAccessibleDescription(help.textContent);
    expect(help).toHaveClass("visually-hidden");
    fireEvent.focus(canvas());
    expect(help).toHaveClass("wf-canvas__hint");
    fireEvent.blur(canvas());
    fireEvent.focus(canvas());
    expect(help).toHaveClass("visually-hidden");
  });

  it("opens at the view of the URL and zooms with the keyboard", async () => {
    renderCanvas(undefined, { path: "/?zoom=1.5&x=100&y=50" });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    await waitFor(() => expect(zoomText()).toBe("150%"));
    fireEvent.keyDown(canvas(), { key: "0" });
    await waitFor(() => expect(zoomText()).toBe("100%"));
    fireEvent.keyDown(canvas(), { key: "+" });
    await waitFor(() => expect(zoomText()).not.toBe("100%"));
    fireEvent.keyDown(canvas(), { key: "-" });
    await waitFor(() => expect(zoomText()).toBe("100%"));
    fireEvent.keyDown(canvas(), { key: "1" });
    expect(zoomText()).toMatch(/%$/);
  });

  it("pans with the arrows and walks the ports of a block", async () => {
    const { container } = renderCanvas(undefined, { path: "/?zoom=1&x=400&y=300" });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const viewport = () => {
      const [x = "0", y = "0"] = /translate\(([-\d.]+)px(?:, ([-\d.]+)px)?\)/.exec(container.querySelector<HTMLElement>(".react-flow__viewport")?.style.transform ?? "")?.slice(1) ?? [];
      return [Number(x), Number(y)];
    };
    await waitFor(() => expect(viewport()).toEqual([0, 0]));
    fireEvent.keyDown(canvas(), { key: "ArrowLeft" });
    await waitFor(() => expect(viewport()).toEqual([40, 0]));
    const block = screen.getByRole("group", { name: "NMS", hidden: true });
    block.focus();
    fireEvent.keyDown(block, { key: "ArrowRight" });
    expect(document.activeElement).toHaveTextContent("detections");
    expect(viewport()).toEqual([40, 0]);
  });
});

describe("WorkflowCanvas editing", () => {
  it("selects every block, clears the selection and deletes it from the keyboard, keeping the focus on the canvas", async () => {
    const onQuickAdd = vi.fn();
    renderCanvas(undefined, { editable: true, onQuickAdd });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    fireEvent.keyDown(canvas(), { key: "a", code: "KeyA", ctrlKey: true });
    expect([...(lastEditor.current?.selection.nodes ?? [])]).toEqual(["f", "s", "n"]);
    fireEvent.keyDown(canvas(), { key: "Escape" });
    expect([...(lastEditor.current?.selection.nodes ?? [])]).toEqual([]);
    act(() => {
      lastEditor.current?.setSelection({ nodes: new Set(["n"]), edges: new Set() });
    });
    const node = screen.getByText("NMS", { selector: ".wf-node__title" }).closest(".react-flow__node") as HTMLElement;
    node.focus();
    fireEvent.keyDown(node, { key: "Delete" });
    await waitFor(() => expect(screen.queryByText("NMS", { selector: ".wf-node__title" })).toBeNull());
    expect(lastEditor.current?.document.nodes.map((item) => item.id)).toEqual(["f", "s"]);
    expect(document.activeElement).toBe(canvas());
    fireEvent.keyDown(canvas(), { key: "/", code: "Slash" });
    expect(onQuickAdd).toHaveBeenCalledTimes(1);
  });

  it.each([
    [true, 1],
    [false, 0],
  ])("adds a block dropped from the palette (editable: %s)", async (editable, calls) => {
    const onDropBlock = vi.fn();
    const { container } = renderCanvas(undefined, { editable, onDropBlock });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const getData = (type: string) => (type === BLOCK_DRAG_TYPE ? "nms@1" : "");
    fireEvent.drop(container.querySelector(".wf-canvas") as HTMLElement, { dataTransfer: { getData }, clientX: 10, clientY: 20 });
    expect(onDropBlock).toHaveBeenCalledTimes(calls);
    expect(onDropBlock.mock.calls.map((call: unknown[]) => call[0])).toEqual(Array.from({ length: calls }, () => "nms@1"));
  });

  it("leaves the editing keys alone while read-only", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    act(() => {
      lastEditor.current?.setSelection({ nodes: new Set(["n"]), edges: new Set() });
    });
    fireEvent.keyDown(canvas(), { key: "Delete" });
    expect(lastEditor.current?.document.nodes).toHaveLength(3);
  });
});
