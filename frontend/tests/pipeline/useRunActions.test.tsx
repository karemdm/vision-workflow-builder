import { act, renderHook, screen, waitFor } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { justSaved } from "../../src/graph/state/saveDialogParam";
import type { PipelineVersion } from "../../src/pipeline/pipelineApi";
import { RunStepError } from "../../src/pipeline/runRefusals";
import { pipelineKeys } from "../../src/pipeline/usePipeline";
import { previewed, runBody, useRunActions, type RunCanvas } from "../../src/pipeline/useRunActions";
import { requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { IMPORT_PREDICT, PIPELINE_STATE, installPipelineApi, startedRun, type PipelineAnswers } from "../helpers/pipeline";
import { Providers } from "../helpers/render";

/** A canvas opened at version 3, with or without unsaved changes. */
function canvasAt(dirty: boolean, base: number | null = 3) {
  return { document: IMPORT_PREDICT, dirty, base, startedFrom: () => base, clear: vi.fn<() => void>() } satisfies RunCanvas;
}

/** Renders the run actions of project "demo" over the fake pipeline API, with the query client. */
function renderActions(answers: PipelineAnswers = {}) {
  installPipelineApi(answers);
  return renderHook(() => ({ actions: useRunActions("demo"), client: useQueryClient() }), { wrapper: Providers });
}

/** The requests sent to a path ending. */
const sent = (ending: string) => requests.filter((request) => request.method === "POST" && request.url.pathname.endsWith(ending));

afterEach(() => justSaved.clear());

describe("runBody", () => {
  it("sends the root block for a block or from run, none for the pipeline, and the skipped blocks when there are", () => {
    expect(runBody(4, { scope: "from", blockId: "import_1" })).toEqual({ version_number: 4, scope: "from", root_block_id: "import_1", dry_run: false });
    expect(runBody(4, { scope: "all", blockId: "import_1" })).toEqual({ version_number: 4, scope: "all", dry_run: false });
    expect(runBody(4, { scope: "all" }, ["predict_1"])).toEqual({ version_number: 4, scope: "all", skip_block_ids: ["predict_1"], dry_run: false });
  });
});

describe("previewed", () => {
  it.each([
    ["all", true],
    ["from", true],
    ["block", false],
  ] as const)("previews a %s run first: %s", (scope, expected) => {
    expect(previewed({ scope, blockId: "import_1" })).toBe(expected);
  });
});

describe("useRunActions", () => {
  it("runs a saved canvas as it is, says how many blocks started and refreshes the block states", async () => {
    const { result } = renderActions();
    act(() => {
      result.current.client.setQueryData(pipelineKeys.state("demo"), PIPELINE_STATE);
    });
    const canvas = canvasAt(false);
    act(() => result.current.actions.run({ scope: "block", blockId: "predict_1" }, canvas));
    expect(await screen.findByText("Pipeline run started: 2 blocks.")).toBeInTheDocument();
    expect(sent("/pipeline/versions")).toHaveLength(0);
    expect(sent("/pipeline/runs")[0]?.body).toEqual({ version_number: 3, scope: "block", root_block_id: "predict_1", dry_run: false });
    expect(result.current.client.getQueryState(pipelineKeys.state("demo"))?.isInvalidated).toBe(true);
    expect(canvas.clear).not.toHaveBeenCalled();
  });

  it("saves unsaved changes as a new canvas version first, then runs that version", async () => {
    const { result } = renderActions();
    const canvas = canvasAt(true);
    act(() => result.current.actions.run({ scope: "all" }, canvas));
    expect(await screen.findByText("Saved as canvas v4 before running.")).toBeInTheDocument();
    await waitFor(() => expect(sent("/pipeline/runs")[0]?.body).toEqual({ version_number: 4, scope: "all", dry_run: true }));
    expect(sent("/pipeline/versions")[0]?.body).toMatchObject({ base_number: 3, note: null });
    expect(canvas.clear).toHaveBeenCalledOnce();
    expect(justSaved.get("vwb.pipelineDraft.demo")).toBe(4);
    expect(result.current.client.getQueryData<PipelineVersion>(pipelineKeys.version("demo", null))?.number).toBe(4);
  });

  it("runs nothing when the changes cannot be saved, keeps them, and forgets the failure on Dismiss", async () => {
    const { result } = renderActions({ save: () => envelope(422, "pipeline_invalid", { issues: [{}] }) });
    const canvas = canvasAt(true);
    act(() => result.current.actions.run({ scope: "all" }, canvas));
    await waitFor(() => expect(result.current.actions.failure).toBeInstanceOf(RunStepError));
    expect((result.current.actions.failure as RunStepError).step).toBe("save");
    expect(sent("/pipeline/runs")).toHaveLength(0);
    expect(canvas.clear).not.toHaveBeenCalled();
    act(() => result.current.actions.dismiss());
    await waitFor(() => expect(result.current.actions.failure).toBeNull());
  });

  it("keeps the saved version when the run is then refused, and the refusal for the controls", async () => {
    const { result } = renderActions({ run: () => envelope(409, "pipeline_run_active", { pipeline_run_id: "r0" }) });
    const canvas = canvasAt(true);
    act(() => result.current.actions.run({ scope: "all" }, canvas));
    await waitFor(() => expect(result.current.actions.failure).toBeInstanceOf(RunStepError));
    expect((result.current.actions.failure as RunStepError).step).toBe("run");
    expect(canvas.clear).toHaveBeenCalledOnce();
    expect(screen.getByText("Saved as canvas v4 before running.")).toBeInTheDocument();
  });

  it("starts one request at a time, and the next once it is done", async () => {
    let answer = (): void => undefined;
    const { result } = renderActions({ run: (request) => new Promise<Response>((resolve) => (answer = () => resolve(startedRun(request)))) });
    act(() => {
      result.current.actions.run({ scope: "all" }, canvasAt(false));
      result.current.actions.run({ scope: "all" }, canvasAt(false));
    });
    await waitFor(() => expect(sent("/pipeline/runs")).toHaveLength(1));
    expect(result.current.actions.busy).toBe(true);
    act(() => answer());
    await waitFor(() => expect(result.current.actions.busy).toBe(false));
    act(() => result.current.actions.run({ scope: "all" }, canvasAt(false)));
    await waitFor(() => expect(sent("/pipeline/runs")).toHaveLength(2));
  });

  it.each([
    [false, 0, false],
    [true, 1, false],
    [true, 1, true],
  ])("opens a block after saving unsaved changes (unsaved: %s, silent: %s)", async (dirty, saves, silent) => {
    const { result } = renderActions();
    const go = vi.fn();
    act(() => result.current.actions.open("predict_1", canvasAt(dirty), go, silent));
    await waitFor(() => expect(go).toHaveBeenCalledWith("predict_1"));
    expect(sent("/pipeline/versions")).toHaveLength(saves);
    expect(sent("/pipeline/runs")).toHaveLength(0);
    expect(screen.queryByText("Saved as canvas v4 before opening the block.") !== null).toBe(dirty && !silent);
  });
});

describe("useRunActions plan preview", () => {
  it("previews the plan of a pipeline run, then runs it with the unticked blocks skipped", async () => {
    const { result } = renderActions();
    act(() => result.current.actions.run({ scope: "from", blockId: "import_1" }, canvasAt(false)));
    await waitFor(() => expect(result.current.actions.preview).not.toBeNull());
    expect(result.current.actions.preview).toMatchObject({ target: { scope: "from", blockId: "import_1" }, version: 3, links: [["import_1", "predict_1"]] });
    act(() => result.current.actions.confirm(["predict_1"]));
    expect(await screen.findByText("Pipeline run started: 2 blocks.")).toBeInTheDocument();
    expect(sent("/pipeline/runs").map((request) => request.body)).toEqual([
      { version_number: 3, scope: "from", root_block_id: "import_1", dry_run: true },
      { version_number: 3, scope: "from", root_block_id: "import_1", skip_block_ids: ["predict_1"], dry_run: false },
    ]);
    expect(result.current.actions.preview).toBeNull();
  });

  it("closes the plan preview on Cancel without running", async () => {
    const { result } = renderActions();
    act(() => result.current.actions.run({ scope: "all" }, canvasAt(false)));
    await waitFor(() => expect(result.current.actions.preview).not.toBeNull());
    act(() => result.current.actions.cancel());
    expect(result.current.actions.preview).toBeNull();
    act(() => result.current.actions.confirm([]));
    expect(sent("/pipeline/runs")).toHaveLength(1);
  });

  it("closes the plan preview and keeps the refusal when the previewed run is refused", async () => {
    const { result } = renderActions({ run: (request) => ((request.body as { dry_run: boolean }).dry_run ? startedRun(request) : envelope(409, "pipeline_run_active")) });
    act(() => result.current.actions.run({ scope: "all" }, canvasAt(false)));
    await waitFor(() => expect(result.current.actions.preview).not.toBeNull());
    act(() => result.current.actions.confirm([]));
    await waitFor(() => expect(result.current.actions.failure).toBeInstanceOf(RunStepError));
    expect(result.current.actions.preview).toBeNull();
  });

  it.each([
    ["the plan", { scope: "all" } as const],
    ["the run", { scope: "block", blockId: "import_1" } as const],
  ])("says when every block was up to date in %s and nothing had to run", async (_what, target) => {
    const { result } = renderActions({ run: (request) => startedRun(request, { import_1: false, predict_1: false }) });
    act(() => result.current.actions.run(target, canvasAt(false)));
    expect(await screen.findByText("Every block is up to date: nothing had to run.")).toBeInTheDocument();
    expect(result.current.actions.preview).toBeNull();
    expect(sent("/pipeline/runs")).toHaveLength(1);
  });
});
