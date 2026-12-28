import { fireEvent, render, screen } from "@testing-library/react";
import type { KeyboardEvent } from "react";
import { describe, expect, it, vi } from "vitest";
import { PAN_STEP } from "../../../src/graph/viewport";
import {
  PORT_ATTRIBUTE,
  REGION_ATTRIBUTE,
  TOOLBAR_ITEM_ATTRIBUTE,
  canvasShortcut,
  cycleRegion,
  editShortcut,
  editorShortcut,
  focusBlock,
  moveInNode,
  moveInToolbar,
  openShortcut,
  type CanvasControls,
  type EditControls,
  type EditorControls,
} from "../../../src/graph/react/editorKeys";

/** Records whether a handler took the key. */
const handled: boolean[] = [];

/** Wraps a key helper so the test can see what it returned. */
function track(helper: (event: KeyboardEvent<HTMLElement>) => boolean) {
  return (event: KeyboardEvent<HTMLElement>) => {
    handled.push(helper(event));
  };
}

describe("cycleRegion", () => {
  /* eslint-disable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex -- test fixtures */
  const renderRegions = (withRegions = true) =>
    render(
      <div onKeyDown={track(cycleRegion)}>
        <button type="button">outside</button>
        {withRegions && (
          <>
            <div {...{ [REGION_ATTRIBUTE]: "toolbar" }}>
              <button type="button">tool</button>
            </div>
            <div {...{ [REGION_ATTRIBUTE]: "empty" }} />
            <div tabIndex={0} aria-label="canvas" {...{ [REGION_ATTRIBUTE]: "canvas" }}>
              <button type="button">inner</button>
            </div>
          </>
        )}
      </div>,
    );
  /* eslint-enable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex */

  it.each([
    ["outside", false, "tool"],
    ["outside", true, "canvas"],
    ["tool", false, "canvas"],
    ["inner", false, "tool"],
    ["tool", true, "canvas"],
    ["canvas", false, "tool"],
  ])("from %s with shift %s, F6 goes to %s", (from, shift, to) => {
    handled.length = 0;
    renderRegions();
    const start = from === "canvas" ? screen.getByLabelText("canvas") : screen.getByRole("button", { name: from });
    start.focus();
    fireEvent.keyDown(start, { key: "F6", shiftKey: shift });
    const target = to === "canvas" ? screen.getByLabelText("canvas") : screen.getByRole("button", { name: to });
    expect(target).toHaveFocus();
    expect(handled).toEqual([true]);
  });

  it.each([
    ["another key", true, "Tab"],
    ["no region", false, "F6"],
  ])("leaves %s alone", (_name, withRegions, key) => {
    handled.length = 0;
    renderRegions(withRegions);
    fireEvent.keyDown(screen.getByRole("button", { name: "outside" }), { key });
    expect(handled).toEqual([false]);
  });
});

describe("moveInToolbar", () => {
  const renderToolbar = () =>
    render(
      <div role="toolbar" onKeyDown={track(moveInToolbar)}>
        {["a", "b", "c"].map((name, index) => (
          <button key={name} type="button" tabIndex={index === 0 ? 0 : -1} {...{ [TOOLBAR_ITEM_ATTRIBUTE]: "" }}>
            {name}
          </button>
        ))}
        <button type="button">plain</button>
      </div>,
    );

  it.each([
    ["a", "ArrowRight", "b"],
    ["a", "ArrowLeft", "c"],
    ["c", "ArrowRight", "a"],
    ["b", "Home", "a"],
    ["a", "End", "c"],
  ])("from %s, %s focuses %s and makes it the only tab stop", (from, key, to) => {
    handled.length = 0;
    renderToolbar();
    screen.getByRole("button", { name: from }).focus();
    fireEvent.keyDown(screen.getByRole("button", { name: from }), { key });
    const target = screen.getByRole("button", { name: to });
    expect(target).toHaveFocus();
    expect(["a", "b", "c"].map((name) => screen.getByRole("button", { name }).tabIndex)).toEqual(
      ["a", "b", "c"].map((name) => (name === to ? 0 : -1)),
    );
    expect(handled).toEqual([true]);
  });

  it.each([
    ["a", "ArrowDown"],
    ["plain", "ArrowRight"],
  ])("leaves %s with %s alone", (from, key) => {
    handled.length = 0;
    renderToolbar();
    screen.getByRole("button", { name: from }).focus();
    fireEvent.keyDown(screen.getByRole("button", { name: from }), { key });
    expect(handled).toEqual([false]);
  });
});

describe("moveInNode", () => {
  /* eslint-disable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex -- test fixtures */
  const renderNode = (ports: string[]) =>
    render(
      <div onKeyDown={track(moveInNode)}>
        <div className="react-flow__node" tabIndex={0} aria-label="node">
          {ports.map((name) => (
            <button key={name} type="button" tabIndex={-1} {...{ [PORT_ATTRIBUTE]: "" }}>
              {name}
            </button>
          ))}
        </div>
        <button type="button">outside</button>
      </div>,
    );
  /* eslint-enable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex */

  it.each([
    ["node", "ArrowRight", "in"],
    ["node", "ArrowLeft", "out"],
    ["in", "ArrowRight", "out"],
    ["out", "ArrowRight", "in"],
    ["in", "ArrowLeft", "out"],
    ["out", "Escape", "node"],
  ])("from %s, %s focuses %s", (from, key, to) => {
    handled.length = 0;
    renderNode(["in", "out"]);
    const start = from === "node" ? screen.getByLabelText("node") : screen.getByRole("button", { name: from });
    start.focus();
    fireEvent.keyDown(start, { key });
    expect(to === "node" ? screen.getByLabelText("node") : screen.getByRole("button", { name: to })).toHaveFocus();
    expect(handled).toEqual([true]);
  });

  it.each([
    ["outside a node", ["in"], "outside", "ArrowRight"],
    ["a node without ports", [], "node", "ArrowRight"],
    ["another key", ["in"], "node", "ArrowUp"],
    ["Escape on the node itself", ["in"], "node", "Escape"],
  ])("leaves %s alone", (_name, ports, from, key) => {
    handled.length = 0;
    renderNode(ports);
    const start = from === "node" ? screen.getByLabelText("node") : screen.getByRole("button", { name: from });
    fireEvent.keyDown(start, { key });
    expect(handled).toEqual([false]);
  });
});

describe("focusBlock", () => {
  it("tries again on the next frames until the new block really has the focus, then goes on", () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame"] });
    render(<div data-testid="canvas" />);
    const canvas = screen.getByTestId("canvas");
    const then = vi.fn();
    focusBlock(canvas, "b", then);
    // React Flow draws the block a frame later, hidden until measured: its first focus() does nothing.
    const block = Object.assign(document.createElement("div"), { className: "react-flow__node", tabIndex: 0 });
    block.dataset.id = "b";
    vi.spyOn(block, "focus").mockImplementationOnce(() => undefined);
    canvas.append(block);
    vi.advanceTimersToNextFrame();
    expect([document.activeElement === block, then.mock.calls.length]).toEqual([false, 0]);
    vi.advanceTimersToNextFrame();
    expect([document.activeElement === block, then.mock.calls.length]).toEqual([true, 1]);
    const missing = vi.fn();
    focusBlock(canvas, "ghost", missing, 2);
    vi.advanceTimersToNextFrame();
    vi.advanceTimersToNextFrame();
    expect(missing).toHaveBeenCalledOnce();
    vi.useRealTimers();
  });
});

describe("canvasShortcut", () => {
  const controls = (): CanvasControls => ({ zoomIn: vi.fn(), zoomOut: vi.fn(), zoomTo: vi.fn(), fitView: vi.fn(), panBy: vi.fn() });

  /* eslint-disable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex -- test fixtures */
  const renderCanvas = (fake: CanvasControls) =>
    render(
      <div tabIndex={0} aria-label="canvas" onKeyDown={track((event) => canvasShortcut(event, fake))}>
        <button type="button">block</button>
        <input aria-label="field" />
      </div>,
    );
  /* eslint-enable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex */

  it.each([
    ["+", "zoomIn", []],
    ["=", "zoomIn", []],
    ["-", "zoomOut", []],
    ["0", "zoomTo", [1]],
    ["1", "fitView", []],
    ["ArrowLeft", "panBy", [PAN_STEP, 0]],
    ["ArrowRight", "panBy", [-PAN_STEP, 0]],
    ["ArrowUp", "panBy", [0, PAN_STEP]],
    ["ArrowDown", "panBy", [0, -PAN_STEP]],
  ] as const)("%s calls %s", (key, action, args) => {
    handled.length = 0;
    const fake = controls();
    renderCanvas(fake);
    fireEvent.keyDown(screen.getByLabelText("canvas"), { key });
    expect(fake[action]).toHaveBeenCalledWith(...args);
    expect(handled).toEqual([true]);
  });

  it.each([
    ["an arrow on a block", "block", { key: "ArrowLeft" }],
    ["a key in a field", "field", { key: "+" }],
    ["a key with Ctrl", "canvas", { key: "+", ctrlKey: true }],
    ["a key with Meta", "canvas", { key: "0", metaKey: true }],
    ["a key with Alt", "canvas", { key: "1", altKey: true }],
    ["another key", "canvas", { key: "z" }],
  ])("leaves %s alone", (_name, target, init) => {
    handled.length = 0;
    const fake = controls();
    renderCanvas(fake);
    const element = target === "block" ? screen.getByRole("button") : target === "field" ? screen.getByRole("textbox") : screen.getByLabelText("canvas");
    fireEvent.keyDown(element, init);
    expect(handled).toEqual([false]);
    expect(Object.values(fake).every((spy) => (spy as ReturnType<typeof vi.fn>).mock.calls.length === 0)).toBe(true);
  });
});

describe("editShortcut and editorShortcut", () => {
  const editControls = (): EditControls => ({ deleteSelection: vi.fn(), duplicate: vi.fn(), selectAll: vi.fn(), clearSelection: vi.fn(), tidy: vi.fn(), quickAdd: vi.fn() });
  const editorControls = (): EditorControls => ({ undo: vi.fn(), redo: vi.fn(), showShortcuts: vi.fn(), save: vi.fn() });

  /* eslint-disable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex -- test fixtures */
  const renderBoth = (edit: EditControls, editor: EditorControls) =>
    render(
      <div tabIndex={0} aria-label="canvas" onKeyDown={track((event) => editShortcut(event, edit) || editorShortcut(event, editor))}>
        <input aria-label="field" />
      </div>,
    );
  /* eslint-enable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex */

  it.each([
    [{ key: "Delete" }, "deleteSelection"],
    [{ key: "Backspace" }, "deleteSelection"],
    [{ key: "a", code: "KeyA", ctrlKey: true }, "selectAll"],
    [{ key: "d", code: "KeyD", metaKey: true }, "duplicate"],
    [{ key: "L", code: "KeyL", shiftKey: true }, "tidy"],
    [{ key: "/", code: "Slash" }, "quickAdd"],
    [{ key: "a", code: "KeyA" }, "quickAdd"],
    [{ key: "Escape" }, "clearSelection"],
    [{ key: "z", code: "KeyZ", ctrlKey: true }, "undo"],
    [{ key: "Z", code: "KeyZ", metaKey: true, shiftKey: true }, "redo"],
    [{ key: "y", code: "KeyY", ctrlKey: true }, "redo"],
    [{ key: "?", code: "Slash", shiftKey: true }, "showShortcuts"],
    [{ key: "s", code: "KeyS", ctrlKey: true }, "save"],
    [{ key: "s", code: "KeyS", metaKey: true }, "save"],
  ])("%j calls %s", (init, action) => {
    handled.length = 0;
    const edit = editControls();
    const editor = editorControls();
    renderBoth(edit, editor);
    fireEvent.keyDown(screen.getByLabelText("canvas"), init);
    expect({ ...edit, ...editor }[action as keyof (EditControls & EditorControls)]).toHaveBeenCalledTimes(1);
    expect(handled).toEqual([true]);
  });

  it("saves with Ctrl+S in a field too, instead of the browser's own Save", () => {
    handled.length = 0;
    const editor = editorControls();
    renderBoth(editControls(), editor);
    const event = new KeyboardEvent("keydown", { key: "s", code: "KeyS", ctrlKey: true, bubbles: true, cancelable: true });
    screen.getByRole("textbox").dispatchEvent(event);
    expect(editor.save).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it.each([
    ["a key in a field", "field", { key: "Delete" }],
    ["undo in a field", "field", { key: "z", code: "KeyZ", ctrlKey: true }],
    ["a key with Alt", "canvas", { key: "Delete", altKey: true }],
    ["Meta+Y", "canvas", { key: "y", code: "KeyY", metaKey: true }],
    ["Ctrl+Shift+S", "canvas", { key: "S", code: "KeyS", ctrlKey: true, shiftKey: true }],
    ["another key", "canvas", { key: "q", code: "KeyQ" }],
  ])("leaves %s alone", (_name, target, init) => {
    handled.length = 0;
    const edit = editControls();
    const editor = editorControls();
    renderBoth(edit, editor);
    fireEvent.keyDown(target === "field" ? screen.getByRole("textbox") : screen.getByLabelText("canvas"), init);
    expect(handled).toEqual([false]);
  });
});

describe("openShortcut", () => {
  it.each([
    ["O on a block", "block", {}, ["n1"]],
    ["O with a modifier", "block", { shiftKey: true }, []],
    ["O on a port of the block", "port", {}, []],
    ["another key", "block", { code: "KeyP" }, []],
  ])("handles %s", (_case, on, keys, opened) => {
    const open = vi.fn();
    /* eslint-disable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex -- test fixture */
    render(
      <div onKeyDown={track((event) => openShortcut(event, open))}>
        <div className="react-flow__node" data-id="n1" tabIndex={0} data-testid="block">
          <button type="button" data-testid="port">
            port
          </button>
        </div>
      </div>,
    );
    /* eslint-enable jsx-a11y/no-static-element-interactions, jsx-a11y/no-noninteractive-tabindex */
    fireEvent.keyDown(screen.getByTestId(on), { key: "o", code: "KeyO", ...keys });
    expect(open.mock.calls.flat()).toEqual(opened);
  });
});
