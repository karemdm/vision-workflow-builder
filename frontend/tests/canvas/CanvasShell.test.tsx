import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { buildCanvasGraph } from "../../src/canvas/canvasGraph";
import { CanvasShell } from "../../src/canvas/CanvasShell";
import { renderInRouter } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi } from "../helpers/pipeline";
import { stubFlowDom, stubScreen } from "../helpers/workflow";

const GRAPH = buildCanvasGraph(IMPORT_PREDICT, PIPELINE_BLOCKS);

/** Renders the shell on a screen size, over the fake pipeline API. */
function renderShell(size: "phone" | "tablet" | "desktop", graph: typeof GRAPH | null, onToggleList = vi.fn()) {
  stubFlowDom();
  stubScreen(size);
  installPipelineApi();
  renderInRouter(<CanvasShell projectId="demo" graph={graph} blocks={PIPELINE_BLOCKS} listRequested={false} onToggleList={onToggleList} />);
  return onToggleList;
}

describe("CanvasShell on a desktop", () => {
  it("shows the palette beside the canvas, which hides and shows again", async () => {
    renderShell("desktop", GRAPH);
    expect(await screen.findByRole("heading", { level: 2, name: "Blocks" })).toBeInTheDocument();
    expect(screen.getByRole("application", { name: "Project canvas" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Hide the blocks" }));
    expect(screen.queryByRole("navigation", { name: "Blocks" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show the blocks" }));
    expect(screen.getByRole("navigation", { name: "Blocks" })).toBeInTheDocument();
  });

  it("switches to the list view with the bar button", async () => {
    const onToggleList = renderShell("desktop", GRAPH);
    await userEvent.click(await screen.findByRole("button", { name: "List view" }));
    expect(onToggleList).toHaveBeenCalledOnce();
  });

  it("opens the hidden palette at its search from the empty canvas", async () => {
    renderShell("desktop", null);
    await userEvent.click(screen.getByRole("button", { name: "Hide the blocks" }));
    await userEvent.click(screen.getByRole("button", { name: "Browse all blocks" }));
    expect(screen.getByRole("searchbox", { name: "Search blocks" })).toHaveFocus();
  });
});

describe("CanvasShell on a tablet", () => {
  it("keeps the palette in a drawer that the Blocks button opens", async () => {
    renderShell("tablet", null);
    expect(screen.queryByRole("navigation", { name: "Blocks" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Blocks" }));
    expect(screen.getByRole("dialog", { name: "Blocks" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search blocks" })).toHaveFocus();
  });
});

describe("CanvasShell on a phone", () => {
  it("shows only the list, with the note that blocks change on a larger screen", async () => {
    renderShell("phone", GRAPH);
    expect(await screen.findByRole("heading", { level: 2, name: "Blocks in run order" })).toBeInTheDocument();
    expect(screen.getByText("Open on a larger screen to change the blocks.")).toBeInTheDocument();
    expect(screen.queryByRole("application")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "List view" })).not.toBeInTheDocument();
  });

  it("still lets the empty canvas open the palette", async () => {
    renderShell("phone", null);
    await userEvent.click(screen.getByRole("button", { name: "Browse all blocks" }));
    expect(screen.getByRole("dialog", { name: "Blocks" })).toBeInTheDocument();
  });
});
