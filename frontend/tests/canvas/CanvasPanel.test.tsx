import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { CanvasPanel } from "../../src/canvas/CanvasPanel";
import { installPipelineApi } from "../helpers/pipeline";
import { renderWithProviders } from "../helpers/render";

/** Renders the right panel of project "demo", with or without a selected block. */
function renderPanel(blockId?: string) {
  installPipelineApi();
  const onClose = vi.fn();
  const onOpen = vi.fn();
  renderWithProviders(<CanvasPanel projectId="demo" blockId={blockId} blockTitle={(id) => `Block ${id}`} onOpen={onOpen} onClose={onClose} />);
  return { onClose, onOpen };
}

describe("CanvasPanel", () => {
  it("shows the project summary with its disk use when no block is selected", async () => {
    renderPanel();
    expect(screen.getByRole("complementary", { name: "Project summary" })).toHaveClass("canvas-panel--summary");
    expect(await screen.findByRole("heading", { name: "Disk use" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Close the panel" })).not.toBeInTheDocument();
  });

  it("shows the Last run of the selected block under its title, opens its screen, and closes with ×", async () => {
    const { onClose, onOpen } = renderPanel("import_1");
    expect(screen.getByRole("complementary", { name: "Last run" })).not.toHaveClass("canvas-panel--summary");
    expect(screen.getByText("Block import_1")).toBeInTheDocument();
    expect(await screen.findByText("No runs yet. Run the block to see its files here.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(onOpen).toHaveBeenCalledWith("import_1");
    await userEvent.click(screen.getByRole("button", { name: "Close the panel" }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
