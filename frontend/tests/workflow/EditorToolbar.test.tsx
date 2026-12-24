import { fireEvent, screen, within } from "@testing-library/react";
import { ReactFlowProvider } from "@xyflow/react";
import { describe, expect, it, vi } from "vitest";
import { EditorToolbar, type EditorToolbarProps, type ToolbarEditing } from "../../src/workflow/EditorToolbar";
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

describe("EditorToolbar", () => {
  it("picks a version, newest marked as latest", () => {
    const props = renderToolbar();
    expect(options()).toEqual(["Version 3 (latest)", "Version 2", "Version 1"]);
    expect(screen.getByRole("combobox")).toHaveValue("2");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1" } });
    expect(props.onOpenVersion).toHaveBeenCalledWith(1);
  });

  it("lists the open version before the version list arrives", () => {
    renderToolbar({ number: 4, versions: [] });
    expect(options()).toEqual(["Version 4 (latest)"]);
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
