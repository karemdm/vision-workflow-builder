import { useState } from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { describe, expect, it, vi } from "vitest";
import { EditorToolbar, type EditorToolbarProps, type ToolbarEditing } from "../../src/inference-graph/EditorToolbar";
import { renderWithProviders } from "../helpers/render";
import { versionPage } from "../helpers/workflow";

/** Renders the toolbar with defaults; returns the callbacks. */
function renderToolbar(overrides: Partial<EditorToolbarProps> = {}) {
  const props: EditorToolbarProps = {
    number: 2,
    versions: versionPage(3, 2, 1).items,
    onOpenVersion: vi.fn(),
    listView: false,
    onToggleListView: vi.fn(),
    listOnly: false,
    ...overrides,
  };
  renderWithProviders(
    <ReactFlowProvider>
      <EditorToolbar {...props} />
    </ReactFlowProvider>,
  );
  return props;
}

/** Editing items with spies. */
const editing = (undoLabel?: string, redoLabel?: string): ToolbarEditing => ({ undoLabel, redoLabel, onUndo: vi.fn(), onRedo: vi.fn(), onTidy: vi.fn() });

/** The text of every version option. */
const options = () => within(screen.getByRole("combobox", { name: "Version" })).getAllByRole("option").map((option) => option.textContent);

/** A toolbar whose last item (Keyboard shortcuts) a "drop" button removes. */
function Changing() {
  const [shortcuts, setShortcuts] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setShortcuts(false)}>
        drop
      </button>
      <EditorToolbar number={2} versions={[]} onOpenVersion={vi.fn()} listView={false} onToggleListView={vi.fn()} listOnly={false} onShowShortcuts={shortcuts ? vi.fn() : undefined} />
    </>
  );
}

describe("EditorToolbar", () => {
  it("picks a version, newest marked as latest", () => {
    const props = renderToolbar();
    expect(options()).toEqual(["Version 3 (latest)", "Version 2", "Version 1"]);
    expect(screen.getByRole("combobox")).toHaveValue("2");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    expect(props.onOpenVersion).toHaveBeenCalledWith(1);
  });

  it.each([
    [4, ["Version 4 (latest)"]],
    [0, ["Not saved yet"]],
  ])("lists the open version %s before the version list arrives (0 is an unsaved first draft)", (number, labels) => {
    renderToolbar({ number, versions: [] });
    expect(options()).toEqual(labels);
  });

  it("switches between the canvas and the list view", () => {
    const props = renderToolbar();
    fireEvent.click(screen.getByRole("button", { name: "Fit to screen" }));
    // Above 60 % the zoom value has no tooltip, so it is plain text and not a toolbar item.
    expect(screen.getByText("100%")).not.toHaveAttribute("data-wf-toolbar-item");
    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(props.onToggleListView).toHaveBeenCalled();
  });

  it.each([
    [false, ["Canvas view"]],
    [true, []],
  ])("in the list view (list only: %s) hides Fit and shows %j", (listOnly, buttons) => {
    renderToolbar({ listView: true, listOnly });
    expect(screen.queryAllByRole("button").map((button) => button.getAttribute("aria-label") ?? button.textContent)).toEqual(buttons);
  });

  it("is one tab stop whose arrow keys move between its items", () => {
    renderToolbar();
    const toolbar = screen.getByRole("toolbar", { name: "Editor tools" });
    expect(toolbar).toHaveAttribute("data-wf-region", "toolbar");
    screen.getByRole("combobox").focus();
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "ArrowRight" });
    expect(screen.getByRole("button", { name: "Fit to screen" })).toHaveFocus();
  });

  it("keeps one item in the Tab order when the item that had it leaves the toolbar", async () => {
    // The shortcuts button stands for the zoom value, which leaves the toolbar when the zoom goes back above 60 %.
    renderWithProviders(
      <ReactFlowProvider>
        <Changing />
      </ReactFlowProvider>,
    );
    const picker = screen.getByRole("combobox", { name: "Version" });
    picker.focus();
    fireEvent.keyDown(picker, { key: "End" });
    expect(screen.getByRole("button", { name: "Keyboard shortcuts" })).toHaveFocus();
    expect(picker.tabIndex).toBe(-1);
    fireEvent.click(screen.getByRole("button", { name: "drop" }));
    await waitFor(() => expect(picker.tabIndex).toBe(0));
  });

  it("names what undo and redo would do, and disables them when there is nothing", () => {
    const items = editing("add NMS");
    const props = renderToolbar({ editing: items, onShowShortcuts: vi.fn() });
    fireEvent.click(screen.getByRole("button", { name: "Undo: add NMS" }));
    expect(items.onUndo).toHaveBeenCalledTimes(1);
    const redo = screen.getByRole("button", { name: "Nothing to redo" });
    expect(redo).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(redo);
    expect(items.onRedo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Tidy up" }));
    expect(items.onTidy).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Keyboard shortcuts" }));
    expect(props.onShowShortcuts).toHaveBeenCalledTimes(1);
  });

  it("on tablets moves Tidy up, Fit, the view switch and the shortcuts into the More actions menu", () => {
    const items = editing(undefined, "add NMS");
    const props = renderToolbar({ editing: items, onShowShortcuts: vi.fn(), compact: true });
    expect(screen.queryByRole("button", { name: "Tidy up" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Redo: add NMS" }));
    expect(items.onRedo).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem").map((item) => item.textContent)).toEqual(["Tidy up", "Fit to screen", "List view", "Keyboard shortcuts"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "List view" }));
    expect(props.onToggleListView).toHaveBeenCalledTimes(1);
  });
});

describe("EditorToolbar save", () => {
  it.each([
    [true, false, "Save a new version (Ctrl/⌘+S)", null],
    [false, false, "No changes to save", "true"],
    [true, true, "Save a new version (Ctrl/⌘+S)", "true"],
  ])("shows the unsaved cue (dirty %s, busy %s) and Save version described as %j", (dirty, busy, description, disabled) => {
    const onSave = vi.fn();
    renderToolbar({ save: { dirty, busy, onSave } });
    expect(screen.queryByText("Unsaved changes") !== null).toBe(dirty);
    const save = screen.getByRole("button", { name: "Save version" });
    expect(save).toHaveAccessibleDescription(description);
    expect(save.getAttribute("aria-disabled")).toBe(disabled);
    fireEvent.click(save);
    // Without changes the click still runs, so the editor can say why nothing opens; while busy it does nothing.
    expect(onSave).toHaveBeenCalledTimes(busy ? 0 : 1);
  });

  it("shows neither the cue nor Save version while read-only", () => {
    renderToolbar();
    expect(screen.queryByRole("button", { name: "Save version" })).toBeNull();
    expect(screen.queryByText("Unsaved changes")).toBeNull();
  });
});
