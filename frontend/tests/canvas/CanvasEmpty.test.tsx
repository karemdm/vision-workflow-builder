import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DOCUMENT } from "../../src/canvas/canvasEdit";
import { CanvasEmpty } from "../../src/canvas/CanvasEmpty";
import { renderWithProviders } from "../helpers/render";
import { PIPELINE_BLOCKS } from "../helpers/pipeline";

describe("CanvasEmpty", () => {
  it("says the canvas is empty and where to start, in both languages", () => {
    const { unmount } = renderWithProviders(<CanvasEmpty onBrowse={vi.fn()} />);
    expect(screen.getByRole("heading", { name: "This canvas is empty." })).toBeInTheDocument();
    expect(screen.getByText(/Start with Import/)).toBeInTheDocument();
    unmount();
    renderWithProviders(<CanvasEmpty onBrowse={vi.fn()} />, { language: "pt" });
    expect(screen.getByText(/Comece pelo Importar/)).toBeInTheDocument();
  });

  it("offers to browse the blocks, and the first-run cards instead of the body when it can be edited", async () => {
    const onBrowse = vi.fn();
    const { unmount } = renderWithProviders(<CanvasEmpty onBrowse={onBrowse} />);
    expect(screen.queryByRole("heading", { name: "How do you want to start?" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Browse all blocks" }));
    expect(onBrowse).toHaveBeenCalledOnce();
    unmount();
    renderWithProviders(<CanvasEmpty onBrowse={onBrowse} firstRun={{ projectId: "demo", catalogue: PIPELINE_BLOCKS, document: EMPTY_DOCUMENT, onStart: vi.fn() }} />);
    expect(screen.getByRole("heading", { name: "How do you want to start?" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "This canvas is empty." })).not.toBeInTheDocument();
    expect(screen.queryByText(/Start with Import:/)).not.toBeInTheDocument();
  });

  it("offers no palette without a browse action (phones)", () => {
    renderWithProviders(<CanvasEmpty />);
    expect(screen.queryByRole("button", { name: "Browse all blocks" })).not.toBeInTheDocument();
  });
});
