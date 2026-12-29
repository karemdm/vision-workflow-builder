import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_DOCUMENT } from "../../src/canvas/canvasEdit";
import { CanvasShell } from "../../src/canvas/CanvasShell";
import { DRAFT_FORMAT } from "../../src/graph/state/draftStorage";
import type { PipelineDocument } from "../../src/pipeline/pipelineApi";
import { requests } from "../helpers/api";
import { renderInRouter } from "../helpers/render";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi, present, type PipelineAnswers } from "../helpers/pipeline";
import { stubFlowDom, stubScreen } from "../helpers/workflow";

/** Renders the shell on a screen size, over the fake pipeline API. */
function renderShell(size: "phone" | "tablet" | "desktop", document: PipelineDocument, answers: PipelineAnswers = {}, onToggleList = vi.fn(), listRequested = false) {
  stubFlowDom();
  stubScreen(size);
  installPipelineApi(answers);
  const { router } = renderInRouter(<CanvasShell projectId="demo" document={document} base={document.nodes.length === 0 ? null : 3} blocks={PIPELINE_BLOCKS} listRequested={listRequested} onToggleList={onToggleList} />);
  return { onToggleList, router };
}

/** The node element of a block title. */
async function nodeOf(title: string): Promise<HTMLElement> {
  return (await screen.findByText(title, { selector: ".wf-node__title" })).closest(".react-flow__node") as HTMLElement;
}

describe("CanvasShell on a desktop", () => {
  it("shows the palette beside the canvas, which hides and shows again", async () => {
    renderShell("desktop", IMPORT_PREDICT);
    expect(await screen.findByRole("heading", { level: 2, name: "Blocks" })).toBeInTheDocument();
    expect(screen.getByRole("application", { name: "Project canvas" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Hide the blocks" }));
    expect(screen.queryByRole("navigation", { name: "Blocks" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show the blocks" }));
    expect(screen.getByRole("navigation", { name: "Blocks" })).toBeInTheDocument();
  });

  it("switches to the list view with the bar button", async () => {
    const { onToggleList } = renderShell("desktop", IMPORT_PREDICT);
    await userEvent.click(await screen.findByRole("button", { name: "List view" }));
    expect(onToggleList).toHaveBeenCalledOnce();
  });

  it("opens the hidden palette at its search from the empty canvas", async () => {
    renderShell("desktop", EMPTY_DOCUMENT);
    await userEvent.click(screen.getByRole("button", { name: "Hide the blocks" }));
    await userEvent.click(screen.getByRole("button", { name: "Browse all blocks" }));
    expect(screen.getByRole("searchbox", { name: "Search blocks" })).toHaveFocus();
  });

  it("adds Import from the palette, then Predict from its Next chip, linked, as undoable steps", async () => {
    renderShell("desktop", EMPTY_DOCUMENT);
    await userEvent.click(within(screen.getByRole("navigation", { name: "Blocks" })).getByRole("button", { name: "Import" }));
    expect(await screen.findByText("Added Import.")).toBeInTheDocument();
    fireEvent.click(await nodeOf("Import"));
    await userEvent.click(await screen.findByRole("button", { name: "Add Predict next" }));
    expect(await screen.findByText("Predict", { selector: ".wf-node__title" })).toBeInTheDocument();
    expect(screen.getByText("Unsaved changes")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo: add Predict" }));
    await waitFor(() => expect(screen.queryByText("Predict", { selector: ".wf-node__title" })).not.toBeInTheDocument());
  });

  it("shows the project summary in the right panel, the selected block's Last run, and the summary again on ×", async () => {
    renderShell("desktop", IMPORT_PREDICT);
    expect(await screen.findByRole("complementary", { name: "Project summary" })).toBeInTheDocument();
    fireEvent.click(await nodeOf("Predict"));
    const panel = await screen.findByRole("complementary", { name: "Last run" });
    expect(within(panel).getByText("Predict")).toBeInTheDocument();
    await userEvent.click(within(panel).getByRole("button", { name: "Close the panel" }));
    expect(await screen.findByRole("complementary", { name: "Project summary" })).toBeInTheDocument();
  });

  it("removes the selected block with the Remove button and brings it back with Undo", async () => {
    renderShell("desktop", IMPORT_PREDICT);
    fireEvent.click(await nodeOf("Predict"));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(screen.queryByText("Predict", { selector: ".wf-node__title" })).not.toBeInTheDocument());
    const notice = screen.getByText("Removed 1 block.", { selector: ".canvas-undo__text" }).parentElement as HTMLElement;
    await userEvent.click(within(notice).getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Predict", { selector: ".wf-node__title" })).toBeInTheDocument();
    expect(screen.queryByText("Removed 1 block.", { selector: ".canvas-undo__text" })).not.toBeInTheDocument();
  });

  it("validates the canvas and lists graph issues and run warnings with Show me", async () => {
    const issue = { code: "pipeline_cycle", message: "loop", node_id: "import_1", edge_id: null, port: null, field: null };
    renderShell("desktop", IMPORT_PREDICT, { check: { valid: false, issues: [issue] } });
    expect(await screen.findByText("1 issue · 1 warning", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(requests.some((request) => request.method === "POST" && request.url.pathname.endsWith("/pipeline/validate"))).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Show" }));
    expect(screen.getByText("Fix the issues to save the canvas. Warnings only stop a block from running.")).toBeInTheDocument();
    expect(screen.getByText(/These blocks form a loop/)).toBeInTheDocument();
    expect(screen.getByText("Predict: “model” is empty. Fill it in before running this block.")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Show me" })[0] as HTMLElement);
    await waitFor(() => expect(document.activeElement).toBe(screen.getByText("Import", { selector: ".wf-node__title" }).closest(".react-flow__node")));
  });

  it("offers the unsaved edits of an earlier visit back, and puts them on the canvas on Restore", async () => {
    const draft = { format: DRAFT_FORMAT, document: { ...IMPORT_PREDICT, nodes: [present(IMPORT_PREDICT.nodes[0])], edges: [] }, base: 3, savedAt: new Date().toISOString() };
    window.localStorage.setItem("vwb.pipelineDraft.demo", JSON.stringify(draft));
    renderShell("desktop", IMPORT_PREDICT);
    const banner = await screen.findByRole("region", { name: "Unsaved changes" });
    expect(within(banner).getByText(/You have unsaved changes to this canvas from/)).toBeInTheDocument();
    await userEvent.click(within(banner).getByRole("button", { name: "Restore" }));
    await waitFor(() => expect(screen.queryByText("Predict", { selector: ".wf-node__title" })).not.toBeInTheDocument());
    expect(screen.queryByRole("region", { name: "Unsaved changes" })).not.toBeInTheDocument();
    window.localStorage.clear();
  });
});

describe("CanvasShell keys", () => {
  it.each([
    ["the canvas", () => screen.getByRole("application", { name: "Project canvas" })],
    ["the page outside the screen", () => document.body],
  ])("shows the keyboard shortcuts of the canvas with ? from %s", async (_place, target) => {
    renderShell("desktop", IMPORT_PREDICT);
    await screen.findByRole("application", { name: "Project canvas" });
    fireEvent.keyDown(target(), { key: "?" });
    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(dialog).getByRole("rowheader", { name: "Ctrl/⌘+Alt+Enter" }).closest("tr")).toHaveTextContent("Run the pipeline");
  });
});

describe("CanvasShell on a tablet", () => {
  it("keeps the palette in a drawer that the Blocks button opens", async () => {
    renderShell("tablet", EMPTY_DOCUMENT);
    expect(screen.queryByRole("navigation", { name: "Blocks" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Blocks" }));
    expect(screen.getByRole("dialog", { name: "Blocks" })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search blocks" })).toHaveFocus();
  });
});

describe("CanvasShell in the list view", () => {
  it("goes back to the canvas with a block selected from Show on canvas, and shows its Last run in the side panel", async () => {
    const { onToggleList } = renderShell("desktop", IMPORT_PREDICT, {}, vi.fn(), true);
    const actions = await screen.findByRole("group", { name: "Actions for Predict" });
    await userEvent.click(within(actions).getByRole("button", { name: "Show on canvas" }));
    expect(onToggleList).toHaveBeenCalledOnce();
    expect(within(await screen.findByRole("complementary", { name: "Last run" })).getByText("Predict")).toBeInTheDocument();
  });

  it("opens the block screen on its Parameters tab from a row", async () => {
    const { router } = renderShell("desktop", IMPORT_PREDICT, {}, vi.fn(), true);
    const actions = await screen.findByRole("group", { name: "Actions for Predict" });
    await userEvent.click(within(actions).getByRole("button", { name: "Parameters" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/predict_1/parameters"));
  });
});

describe("CanvasShell on a phone", () => {
  it("shows only the list, with the note that blocks change on a larger screen", async () => {
    renderShell("phone", IMPORT_PREDICT);
    expect(await screen.findByRole("heading", { level: 2, name: "Blocks in run order" })).toBeInTheDocument();
    expect(screen.getByText("Open on a larger screen to change the blocks.")).toBeInTheDocument();
    expect(screen.queryByRole("application")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "List view" })).not.toBeInTheDocument();
  });

  it("gives each row Open and a ⋯ menu whose Last run opens a sheet, with no edit action", async () => {
    renderShell("phone", IMPORT_PREDICT);
    await userEvent.click(await screen.findByRole("button", { name: "Actions for Import" }));
    const items = within(screen.getByRole("menu")).getAllByRole("menuitem").map((item) => item.textContent);
    expect(items).toEqual(["Last run"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Last run" }));
    expect(await screen.findByRole("dialog", { name: "Last run" })).toHaveTextContent("Import");
  });

  it("says the empty canvas is empty, with no palette and no card, when it cannot be saved", () => {
    renderShell("phone", EMPTY_DOCUMENT);
    expect(screen.getByRole("heading", { name: "This canvas is empty." })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Import images" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Browse all blocks" })).not.toBeInTheDocument();
  });
});
