import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { buildCanvasGraph } from "../../src/canvas/canvasGraph";
import { canvasRunNames } from "../../src/canvas/CanvasRun";
import { DRAFT_FORMAT } from "../../src/graph/state/draftStorage";
import { createI18n } from "../../src/i18n/i18n";
import { requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi, pipelineVersion, pipelineVersionPage, type PipelineAnswers } from "../helpers/pipeline";
import { renderPage } from "../helpers/render";
import { stubFlowDom, stubScreen } from "../helpers/workflow";

/** Opens canvas v3 (Import → Predict, the latest) on a desktop, over the fake pipeline API. */
async function openCanvas(answers: PipelineAnswers = {}, path = "/p/demo/canvas") {
  stubFlowDom();
  stubScreen("desktop");
  installPipelineApi({ versions: { latest: pipelineVersion(3), "2": pipelineVersion(2) }, list: pipelineVersionPage(3, 2), ...answers });
  const page = await renderPage(path);
  await screen.findByRole("application", { name: "Project canvas" });
  await waitFor(() => expect(page.router.state.location.search).toContain("zoom="));
  return page;
}

/** The canvas node of a block title. */
async function nodeOf(title: string): Promise<HTMLElement> {
  return (await screen.findByText(title, { selector: ".wf-node__title" })).closest(".react-flow__node") as HTMLElement;
}

/** The run requests sent so far. */
const runs = () => requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith("/pipeline/runs")).map((request) => request.body);

/** Presses a run key on the canvas. */
const press = (keys: { shiftKey?: boolean; altKey?: boolean }) => fireEvent.keyDown(screen.getByRole("application", { name: "Project canvas" }), { key: "Enter", ctrlKey: true, ...keys });

afterEach(() => window.localStorage.clear());

describe("CanvasRun", () => {
  it("saves the unsaved changes as canvas v4, then runs that version", async () => {
    await openCanvas();
    fireEvent.click(await nodeOf("Import"));
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    await userEvent.click(screen.getByRole("button", { name: "Run pipeline" }));
    expect(await screen.findByText("Saved as canvas v4 before running.")).toBeInTheDocument();
    expect(await screen.findByText("Pipeline run started: 2 blocks.")).toBeInTheDocument();
    expect(runs()).toEqual([{ version_number: 4, scope: "all", dry_run: false }]);
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Canvas history" })).toHaveDisplayValue("canvas v4 (latest)"));
  });

  it("says which block has not run yet and runs from it", async () => {
    let first = true;
    const run = (): Response => {
      const answer = first ? envelope(409, "input_not_ready", { block_id: "predict_1", port: "items", upstream_block_id: "import_1" }) : Response.json({ plan: [] }, { status: 202 });
      first = false;
      return answer;
    };
    await openCanvas({ run });
    fireEvent.click(await nodeOf("Predict"));
    await userEvent.click(within(screen.getByRole("group", { name: "Run Predict" })).getByRole("button", { name: "Run block" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Import has not run yet. Run it first.");
    await userEvent.click(within(alert).getByRole("button", { name: "Run from Import" }));
    await screen.findByText("Every block is up to date: nothing had to run.");
    expect(runs()).toEqual([
      { version_number: 3, scope: "block", root_block_id: "predict_1", dry_run: false },
      { version_number: 3, scope: "from", root_block_id: "import_1", dry_run: false },
    ]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows the block that is not ready with Show me", async () => {
    await openCanvas({ run: () => envelope(409, "input_not_ready", { block_id: "import_1", field: "source_path" }) });
    await userEvent.click(screen.getByRole("button", { name: "Run pipeline" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Import cannot run: “source folder” is empty. Fill it in, then run again.");
    await userEvent.click(within(alert).getByRole("button", { name: "Show me" }));
    expect(await screen.findByRole("group", { name: "Run Import" })).toBeInTheDocument();
  });

  it("runs with the keys: the selected block, from it, and the pipeline; without a selection it says to select one", async () => {
    await openCanvas();
    press({});
    expect(await screen.findByText("Select a block to run it.")).toBeInTheDocument();
    fireEvent.click(await nodeOf("Import"));
    press({});
    await waitFor(() => expect(runs()).toHaveLength(1));
    press({ shiftKey: true });
    await waitFor(() => expect(runs()).toHaveLength(2));
    press({ altKey: true });
    await waitFor(() => expect(runs()).toHaveLength(3));
    expect(runs().map((body) => (body as { scope: string }).scope)).toEqual(["block", "from", "all"]);
  });

  it("refuses to run while unsaved changes of an earlier visit wait for Restore or Discard", async () => {
    window.localStorage.setItem("vwb.pipelineDraft.demo", JSON.stringify({ format: DRAFT_FORMAT, base: 3, savedAt: "2026-12-27T10:00:00Z", document: { ...IMPORT_PREDICT, edges: [] } }));
    await openCanvas();
    await userEvent.click(screen.getByRole("button", { name: "Run pipeline" }));
    expect(await screen.findByText("Restore or discard the unsaved changes first.", { selector: ".toast__message" })).toBeInTheDocument();
    expect(runs()).toEqual([]);
  });

  it("has no run controls on an older canvas", async () => {
    await openCanvas({}, "/p/demo/canvas?v=2");
    expect(screen.queryByRole("button", { name: "Run pipeline" })).not.toBeInTheDocument();
  });
});

describe("canvasRunNames", () => {
  it("names blocks by title, ports and parameters in words, and a parameter of a missing block by its key", () => {
    const t = createI18n("en").t;
    const missing = { ...IMPORT_PREDICT, nodes: [...IMPORT_PREDICT.nodes, { id: "old_1", block: "gone@1", title: null, params: {}, ui: {} }] };
    const names = canvasRunNames(buildCanvasGraph(missing, PIPELINE_BLOCKS), t);
    expect([names.block("predict_1"), names.port("items"), names.field("import_1", "source_path"), names.field("old_1", "model_id"), names.field("old_1", "other")]).toEqual([
      "Predict",
      "items",
      "source folder",
      "model",
      "other",
    ]);
  });
});
