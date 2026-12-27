import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasEmpty } from "../../src/canvas/CanvasEmpty";
import { renderWithProviders } from "../helpers/render";

describe("CanvasEmpty", () => {
  it("says the canvas is empty and where to start, in both languages", () => {
    const { unmount } = renderWithProviders(<CanvasEmpty onBrowse={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "This canvas is empty." })).toBeInTheDocument();
    expect(screen.getByText(/Start with Import/)).toBeInTheDocument();
    unmount();
    renderWithProviders(<CanvasEmpty onBrowse={vi.fn()} />, { language: "pt" });
    expect(screen.getByText(/Comece pelo Importar/)).toBeInTheDocument();
  });

  it("offers to browse the blocks, and Add Import only when it can add", async () => {
    const onBrowse = vi.fn();
    const onAddImport = vi.fn();
    const { rerender } = renderWithProviders(<CanvasEmpty onBrowse={onBrowse} />);
    expect(screen.queryByRole("button", { name: "Add Import" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Browse all blocks" }));
    expect(onBrowse).toHaveBeenCalledOnce();
    rerender(<CanvasEmpty onBrowse={onBrowse} onAddImport={onAddImport} />);
    await userEvent.click(screen.getByRole("button", { name: "Add Import" }));
    expect(onAddImport).toHaveBeenCalledOnce();
  });
});
