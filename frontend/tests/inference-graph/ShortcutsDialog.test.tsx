import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SHORTCUT_ROWS, ShortcutsDialog } from "../../src/inference-graph/ShortcutsDialog";
import { renderWithProviders } from "../helpers/render";

describe("ShortcutsDialog", () => {
  it("lists every shortcut with its keys, action and place, and closes with Esc", () => {
    const onClose = vi.fn();
    renderWithProviders(<ShortcutsDialog open onClose={onClose} />);
    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    // A wide dialog, so the Action column is not squeezed.
    expect(dialog).toHaveClass("dialog--wide");
    expect(within(dialog).getAllByRole("row")).toHaveLength(SHORTCUT_ROWS.length + 1);
    expect(within(dialog).getByRole("rowheader", { name: "Ctrl/⌘+Z" }).closest("tr")).toHaveTextContent("Undo");
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("renders nothing when closed", () => {
    renderWithProviders(<ShortcutsDialog open={false} onClose={vi.fn()} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
