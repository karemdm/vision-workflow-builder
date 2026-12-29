import { act, fireEvent, screen } from "@testing-library/react";
import { Maximize, List } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { EditorMoreMenu, menuPosition } from "../../src/inference-graph/EditorMoreMenu";
import { renderWithProviders } from "../helpers/render";

/** Renders the menu with two actions; returns their handlers. */
function renderMenu() {
  const fit = vi.fn();
  const list = vi.fn();
  renderWithProviders(
    <div>
      <EditorMoreMenu
        actions={[
          { id: "fit", label: "Fit", icon: Maximize, onSelect: fit },
          { id: "list", label: "List", icon: List, onSelect: list },
        ]}
      />
      <button type="button">outside</button>
    </div>,
  );
  return { fit, list };
}

/** Opens the menu and lets its first item take focus. */
function open() {
  vi.useFakeTimers({ toFake: ["requestAnimationFrame"] });
  fireEvent.click(screen.getByRole("button", { name: "More actions" }));
  act(() => {
    vi.advanceTimersToNextFrame();
  });
  vi.useRealTimers();
}

describe("EditorMoreMenu", () => {
  it("opens a menu whose arrows move between the items", () => {
    renderMenu();
    const button = screen.getByRole("button", { name: "More actions" });
    expect(button).toHaveAttribute("aria-haspopup", "menu");
    open();
    expect(button).toHaveAttribute("aria-expanded", "true");
    const [fit, list] = screen.getAllByRole("menuitem");
    expect(fit).toHaveFocus();
    fireEvent.keyDown(fit as HTMLElement, { key: "ArrowDown" });
    expect(list).toHaveFocus();
    fireEvent.keyDown(list as HTMLElement, { key: "ArrowDown" });
    expect(fit).toHaveFocus();
    fireEvent.keyDown(fit as HTMLElement, { key: "End" });
    expect(list).toHaveFocus();
    fireEvent.keyDown(list as HTMLElement, { key: "x" });
    fireEvent.keyDown(list as HTMLElement, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(button).toHaveFocus();
  });

  it("runs an item and closes; leaving the menu closes it too", () => {
    const { list } = renderMenu();
    open();
    fireEvent.click(screen.getByRole("menuitem", { name: "List" }));
    expect(list).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();
    open();
    fireEvent.blur(screen.getByRole("menuitem", { name: "Fit" }), { relatedTarget: screen.getByRole("button", { name: "outside" }) });
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("draws the menu above the page, outside a scrolling box, and stays open while the focus moves into it", () => {
    renderWithProviders(
      <section style={{ overflow: "auto" }} data-testid="list">
        <EditorMoreMenu inToolbar={false} actions={[{ id: "a", label: "Run block", icon: List, onSelect: vi.fn() }]} />
      </section>,
    );
    const button = screen.getByRole("button", { name: "More actions" });
    fireEvent.click(button);
    const menu = screen.getByRole("menu");
    expect(menu.parentElement).toBe(document.body);
    expect(screen.getByTestId("list")).not.toContainElement(menu);
    expect(menu.style.top).toBe("0px");
    fireEvent.blur(button, { relatedTarget: screen.getByRole("menuitem", { name: "Run block" }) });
    expect(screen.getByRole("menu")).toBeInTheDocument();
  });

  it("takes its own name outside the toolbar, as a plain tab stop, and shows a disabled item", () => {
    const reset = vi.fn();
    renderWithProviders(<EditorMoreMenu label="Params actions" inToolbar={false} actions={[{ id: "reset", label: "Reset all", icon: List, onSelect: reset, disabled: true }]} />);
    const button = screen.getByRole("button", { name: "Params actions" });
    expect(button).not.toHaveAttribute("tabindex");
    expect(button).not.toHaveAttribute("data-wf-toolbar-item");
    fireEvent.click(button);
    expect(screen.getByRole("menu", { name: "Params actions" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("menuitem", { name: "Reset all" }));
    expect(screen.getByRole("menuitem", { name: "Reset all" })).toBeDisabled();
    expect(reset).not.toHaveBeenCalled();
  });
});

describe("EditorMoreMenu destructive action", () => {
  it("marks a danger action so it is drawn in the danger colour", () => {
    renderWithProviders(
      <EditorMoreMenu inToolbar={false} actions={[{ id: "a", label: "Plain", icon: List, onSelect: vi.fn() }, { id: "b", label: "Remove", icon: List, onSelect: vi.fn(), danger: true }]} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    expect(screen.getByRole("menuitem", { name: "Remove" })).toHaveClass("wf-more__item--danger");
    expect(screen.getByRole("menuitem", { name: "Plain" })).not.toHaveClass("wf-more__item--danger");
  });
});

describe("EditorMoreMenu text button", () => {
  it("shows its text instead of the icon, keeps its own name, and marks the current item", () => {
    renderWithProviders(
      <EditorMoreMenu text="Predict" label="Predict, go to another block" inToolbar={false} actions={[{ id: "a", label: "Import", icon: List, onSelect: vi.fn() }, { id: "b", label: "Predict", icon: List, onSelect: vi.fn(), current: true }]} />,
    );
    const button = screen.getByRole("button", { name: "Predict, go to another block" });
    expect(button).toHaveTextContent("Predict");
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("menuitem", { name: "Predict" })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("menuitem", { name: "Import" })).not.toHaveAttribute("aria-current");
  });
});

describe("EditorMoreMenu in a dialog", () => {
  it("draws the menu inside the dialog holding its button, so it stays above the dialog and in its Tab loop", () => {
    renderWithProviders(
      <div role="dialog" aria-label="Inspector">
        <div style={{ overflow: "auto" }}>
          <EditorMoreMenu inToolbar={false} actions={[{ id: "a", label: "Reset all", icon: List, onSelect: vi.fn() }]} />
        </div>
      </div>,
    );
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    expect(screen.getByRole("menu").parentElement).toBe(screen.getByRole("dialog", { name: "Inspector" }));
  });
});

describe("menuPosition", () => {
  const viewport = { width: 375, height: 812 };
  const menu = { width: 200, height: 180 };
  it.each([
    ["under the button, end edges lined up", { left: 323, top: 100, right: 363, bottom: 140 }, { left: 163, top: 140 }],
    ["above the button near the bottom edge", { left: 323, top: 760, right: 363, bottom: 800 }, { left: 163, bottom: 52 }],
    ["kept inside the start edge", { left: 8, top: 100, right: 48, bottom: 140 }, { left: 0, top: 140 }],
    ["kept inside the end edge", { left: 340, top: 0, right: 420, bottom: 40 }, { left: 175, top: 40 }],
  ])("opens %s", (_case, trigger, expected) => {
    expect(menuPosition(trigger, menu, viewport)).toEqual(expected);
  });

  it("stays under the button when it fits on neither side but below has more room", () => {
    expect(menuPosition({ left: 323, top: 300, right: 363, bottom: 340 }, { width: 200, height: 600 }, viewport)).toEqual({ left: 163, top: 340 });
  });
});
