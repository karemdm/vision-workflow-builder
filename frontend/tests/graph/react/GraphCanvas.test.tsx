import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { BLOCK_DRAG_TYPE } from "../../../src/graph/react/GraphCanvas";
import { lastEditor, renderCanvas } from "../../helpers/flow";
import { CHAIN, workflowDocument } from "../../helpers/workflow";

/** The canvas widget. */
const canvas = () => screen.getByRole("application", { name: "Workflow canvas" });

/** The translation of the drawing on screen, as [x, y]. */
const translation = (container: HTMLElement) => {
  const [x = "0", y = "0"] = /translate\(([-\d.]+)px(?:, ([-\d.]+)px)?\)/.exec(container.querySelector<HTMLElement>(".react-flow__viewport")?.style.transform ?? "")?.slice(1) ?? [];
  return [Number(x), Number(y)];
};

/** The zoom shown by the floating control. */
const zoomText = () => screen.getByRole("group", { name: "Zoom" }).querySelector(".wf-zoom__value")?.textContent;

describe("GraphCanvas", () => {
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

  it("tabs through the blocks in run order, then the connections in run order, then the zoom control", async () => {
    // The document lists the connections out of run order.
    renderCanvas(workflowDocument(CHAIN.nodes, [...CHAIN.edges].reverse()));
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const tab = (shiftKey = false) => {
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Tab", shiftKey });
      return document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent;
    };
    canvas().focus();
    expect([tab(), tab(), tab(), tab(), tab(), tab()]).toEqual([
      "Class filter",
      "Score and size filter",
      "NMS",
      "Class filter › detections to Score and size filter › detections",
      "Score and size filter › detections to NMS › detections",
      "Zoom out",
    ]);
    expect(tab(true)).toBe("Score and size filter › detections to NMS › detections");
    const block = screen.getByRole("group", { name: "NMS", hidden: true });
    block.focus();
    fireEvent.keyDown(block, { key: "ArrowRight" });
    expect(tab()).toBe("Class filter › detections to Score and size filter › detections");
  });

  it("reports a click on a block, so a tablet can open the drawer again for the selected block", async () => {
    const onNodeClick = vi.fn();
    renderCanvas(CHAIN, { onNodeClick });
    fireEvent.click(await screen.findByText("NMS", { selector: ".wf-node__title" }));
    expect(onNodeClick).toHaveBeenCalledWith("n");
  });

  it("hides the React Flow attribution (credited in the app menu)", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    expect(document.querySelector(".react-flow__attribution")).toBeNull();
  });

  it("shows the keyboard help on its first keyboard focus only, never after a click", async () => {
    renderCanvas();
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const help = screen.getByText(/Tab moves through the blocks/);
    expect(canvas()).toHaveAccessibleDescription(help.textContent);
    expect(help).toHaveClass("visually-hidden");
    fireEvent.pointerDown(canvas());
    act(() => canvas().focus());
    expect(help).toHaveClass("visually-hidden");
    act(() => canvas().blur());
    act(() => canvas().focus());
    expect(help).toHaveClass("wf-canvas__hint");
    act(() => canvas().blur());
    act(() => canvas().focus());
    expect(help).toHaveClass("visually-hidden");
  });
});

describe("WorkflowCanvas keyboard", () => {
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
    const viewport = () => translation(container);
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

  it("moves the focus to the first copy after Ctrl+D, titled so it can be told from the original, and pans it into view", async () => {
    // The view shows canvas units 0–800 × 0–600; NMS is drawn at (640, 0), so its copy (664, 168) sticks out right.
    const { container } = renderCanvas(undefined, { editable: true, path: "/?zoom=1&x=400&y=300" });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    await waitFor(() => expect(translation(container)).toEqual([0, 0]));
    act(() => {
      lastEditor.current?.setSelection({ nodes: new Set(["n"]), edges: new Set() });
    });
    const node = screen.getByRole("group", { name: "NMS", hidden: true });
    node.focus();
    fireEvent.keyDown(node, { key: "d", code: "KeyD", ctrlKey: true });
    await waitFor(() => expect(document.activeElement).toHaveAttribute("data-id", "n_2"));
    expect(document.activeElement).toHaveAccessibleName("NMS (copy), NMS");
    // Centred on the 240 × 144 copy: (664 + 120, 168 + 72) goes to the middle of the 800 × 600 view.
    await waitFor(() => expect(translation(container)).toEqual([-384, 60]));
  });

  it("announces a keyboard move politely, never through React Flow's own English message", async () => {
    renderCanvas(undefined, { editable: true });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    act(() => {
      lastEditor.current?.setSelection({ nodes: new Set(["n"]), edges: new Set() });
    });
    const node = screen.getByRole("group", { name: "NMS", hidden: true });
    node.focus();
    fireEvent.keyDown(node, { key: "ArrowDown" });
    await waitFor(() => expect(lastEditor.current?.announcement).toBe("Moved 1 block."));
    expect(document.querySelector("[aria-live='assertive']")?.textContent).toBe("");
  });

  it("fits the view after Tidy up, so no block is left off screen or under the zoom control", async () => {
    renderCanvas(undefined, { editable: true, path: "/?zoom=1.5&x=100&y=50" });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    await waitFor(() => expect(zoomText()).toBe("150%"));
    fireEvent.keyDown(canvas(), { key: "L", code: "KeyL", shiftKey: true });
    await waitFor(() => expect(zoomText()).not.toBe("150%"));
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

describe("WorkflowCanvas while the local draft waits", () => {
  it("snaps a refused move back to where the document has the block, and shows why", async () => {
    const { container } = renderCanvas(undefined, { editable: true, lock: "Answer first." });
    await screen.findByText("NMS", { selector: ".wf-node__title" });
    const drawn = () => container.querySelector<HTMLElement>(".react-flow__node[data-id='n']")?.style.transform;
    const before = drawn();
    act(() => {
      lastEditor.current?.setSelection({ nodes: new Set(["n"]), edges: new Set() });
    });
    const node = screen.getByRole("group", { name: "NMS", hidden: true });
    node.focus();
    fireEvent.keyDown(node, { key: "ArrowDown" });
    await waitFor(() => expect(lastEditor.current?.announcement).toBe("Answer first."));
    expect(await screen.findByText("Answer first.", { selector: ".toasts__list *" })).toBeInTheDocument();
    await waitFor(() => expect(drawn()).toBe(before));
  });
});
