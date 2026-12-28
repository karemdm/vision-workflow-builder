import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { BlockUi } from "../../src/blocks/_registry";
import { buildCanvasGraph } from "../../src/canvas/canvasGraph";
import type { PipelineState } from "../../src/pipeline/pipelineStateApi";
import { BlockFrame, savedCanvas } from "../../src/stage/BlockFrame";
import { screenOf, type BlockScreenReady } from "../../src/stage/useBlockScreen";
import { requests } from "../helpers/api";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, PIPELINE_STATE, installPipelineApi, pipelineVersion, present } from "../helpers/pipeline";
import { renderInRouter, renderPage } from "../helpers/render";

/** The block states with some blocks changed. */
function stateWith(blocks: Record<string, Partial<PipelineState["blocks"][string]>>, active = PIPELINE_STATE.active_pipeline_run): PipelineState {
  const next = { ...PIPELINE_STATE.blocks };
  Object.entries(blocks).forEach(([id, change]) => (next[id] = { ...present(PIPELINE_STATE.blocks[id]), ...change }));
  return { ...PIPELINE_STATE, blocks: next, active_pipeline_run: active };
}

/** Opens a tab of a block of canvas v3 (Import → Predict). */
async function openBlock(path: string, state?: PipelineState) {
  installPipelineApi({ versions: { latest: pipelineVersion(3) }, state });
  const page = await renderPage(path);
  await screen.findByRole("navigation", { name: /^Tabs of / });
  return page;
}

/** The run requests sent so far. */
const runs = () => requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/pipeline/runs")).map((request) => request.body);

describe("BlockFrame", () => {
  it("has the back link to the canvas with the block selected, the block's state and key count, and its tabs", async () => {
    await openBlock("/p/demo/blocks/import_1/files");
    expect(screen.getByRole("heading", { level: 1, name: "Import" })).toBeInTheDocument();
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Canvas" })).toHaveAttribute("href", "/p/demo/canvas?node=import_1");
    expect((await screen.findAllByText("Up to date")).length).toBeGreaterThan(0);
    const tabs = screen.getByRole("navigation", { name: "Tabs of Import" });
    expect(within(tabs).getAllByRole("link").map((link) => link.textContent)).toEqual(["Import", "Tasks", "Images", "Runs and files"]);
    expect(within(tabs).getByRole("link", { name: "Runs and files" })).toHaveAttribute("aria-current", "page");
  });

  it("runs the block on the saved canvas without saving, and offers no Run pipeline", async () => {
    await openBlock("/p/demo/blocks/import_1/parameters", stateWith({}, null));
    expect(screen.queryByRole("button", { name: "Run pipeline" })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Run block" }));
    await waitFor(() => expect(runs()).toEqual([{ version_number: 3, scope: "block", root_block_id: "import_1", dry_run: false }]));
    expect(requests.some((request) => request.method === "POST" && request.url.pathname.endsWith("/versions"))).toBe(false);
  });

  it("says why a stale block needs a run and runs it from the banner", async () => {
    await openBlock("/p/demo/blocks/import_1/parameters", stateWith({ import_1: { state: "stale", stale_reasons: ["params_changed"] } }, null));
    const banner = await screen.findByText(/Inputs or settings changed since the last run\./);
    await userEvent.click(within(banner.closest(".block-frame__stale") as HTMLElement).getByRole("button", { name: "Run block" }));
    await waitFor(() => expect(runs()).toHaveLength(1));
  });

  it("shows the blocked card on a work tab when the block feeding it never ran, and runs that block", async () => {
    installPipelineApi({ state: stateWith({ import_1: { state: "never_run", last_run: null, key_count: null } }, null) });
    const screenOfPredict = screenOf(buildCanvasGraph(IMPORT_PREDICT, PIPELINE_BLOCKS), pipelineVersion(3), "predict_1") as BlockScreenReady;
    const ui: BlockUi = { tabs: [{ id: "results", labelKey: "stage.tabs.files" }], defaultView: "results", Results: () => null, Parameters: () => null, runsColumns: [] };
    renderInRouter(
      <BlockFrame projectId="demo" screen={screenOfPredict} ui={ui} tab="results">
        <p>work area</p>
      </BlockFrame>,
      { path: "/p/demo/blocks/predict_1/results" },
    );
    expect(await screen.findByText("Import has not run yet. Run it to see this block's data here.")).toBeInTheDocument();
    expect(screen.queryByText("work area")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Run Import" }));
    await waitFor(() => expect(runs()).toEqual([{ version_number: 3, scope: "block", root_block_id: "import_1", dry_run: false }]));
  });

  it("opens a work tab that needs no input, such as an editor, before the block feeding it ran", async () => {
    installPipelineApi({ state: stateWith({ import_1: { state: "never_run", last_run: null, key_count: null } }, null) });
    const screenOfPredict = screenOf(buildCanvasGraph(IMPORT_PREDICT, PIPELINE_BLOCKS), pipelineVersion(3), "predict_1") as BlockScreenReady;
    const ui: BlockUi = { tabs: [{ id: "graph", labelKey: "stage.tabs.files", needsNoInput: true }], defaultView: "graph", Results: () => null, Parameters: () => null, runsColumns: [] };
    renderInRouter(
      <BlockFrame projectId="demo" screen={screenOfPredict} ui={ui} tab="graph">
        <p>work area</p>
      </BlockFrame>,
      { path: "/p/demo/blocks/predict_1/graph" },
    );
    expect(await screen.findByText("work area")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Run Import" })).not.toBeInTheDocument();
  });

  it("walks to the next and the previous block in run order with Alt+arrows", async () => {
    const { router } = await openBlock("/p/demo/blocks/import_1/files");
    fireEvent.keyDown(within(screen.getByRole("main")).getByRole("link", { name: "Canvas" }), { key: "ArrowDown", altKey: true });
    // Predict opens on its default tab, Results.
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/predict_1/results"));
    // Predict is the last block: Alt+↓ stays, Alt+↑ goes back to Import.
    fireEvent.keyDown(await within(screen.getByRole("main")).findByRole("link", { name: "Canvas" }), { key: "ArrowDown", altKey: true });
    expect(router.state.location.pathname).toBe("/p/demo/blocks/predict_1/results");
    fireEvent.keyDown(within(screen.getByRole("main")).getByRole("link", { name: "Canvas" }), { key: "ArrowUp", altKey: true });
    await waitFor(() => expect(router.state.location.pathname).toBe("/p/demo/blocks/import_1/tasks"));
  });

  it("gives the run actions the saved canvas as it is", () => {
    const canvas = savedCanvas(pipelineVersion(3));
    expect(canvas).toMatchObject({ dirty: false, base: 3 });
    expect(canvas.startedFrom()).toBe(3);
  });
});
