import { screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CANVAS_SHORTCUT_ROWS, CanvasShortcuts } from "../../src/canvas/CanvasShortcuts";
import { renderWithProviders } from "../helpers/render";

describe("CanvasShortcuts", () => {
  it("lists the editor keys the canvas shares and its own, in Portuguese too", () => {
    renderWithProviders(<CanvasShortcuts open onClose={vi.fn()} />, { language: "pt" });
    const dialog = screen.getByRole("dialog", { name: "Atalhos de teclado" });
    expect(within(dialog).getAllByRole("row")).toHaveLength(CANVAS_SHORTCUT_ROWS.length + 1);
    expect(within(dialog).getByRole("rowheader", { name: "Ctrl/⌘+Z" }).closest("tr")).toHaveTextContent("Desfazer");
    expect(within(dialog).getByRole("rowheader", { name: "O" }).closest("tr")).toHaveTextContent("Abrir a tela do bloco em foco");
    // The canvas has no F6 region cycle.
    expect(within(dialog).queryByRole("rowheader", { name: "F6 / Shift+F6" })).not.toBeInTheDocument();
  });
});
