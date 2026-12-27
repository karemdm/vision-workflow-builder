import { act, renderHook, screen, waitFor } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { justSaved } from "../../src/graph/state/saveDialogParam";
import type { PipelineVersion } from "../../src/pipeline/pipelineApi";
import { RunStepError } from "../../src/pipeline/runRefusals";
import { pipelineKeys } from "../../src/pipeline/usePipeline";
import { runBody, useRunActions, type RunCanvas } from "../../src/pipeline/useRunActions";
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
  it("sends the root block for a block or from run, and none for the pipeline", () => {
    expect(runBody(4, { scope: "from", blockId: "import_1" })).toEqual({ version_number: 4, scope: "from", root_block_id: "import_1", dry_run: false });
    expect(runBody(4, { scope: "all", blockId: "import_1" })).toEqual({ version_number: 4, scope: "all", dry_run: false });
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
    await waitFor(() => expect(sent("/pipeline/runs")[0]?.body).toMatchObject({ version_number: 4, scope: "all" }));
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

  it("says when every block was up to date and nothing had to run", async () => {
    const { result } = renderActions({ run: (request) => startedRun(request, { import_1: false, predict_1: false }) });
    act(() => result.current.actions.run({ scope: "all" }, canvasAt(false)));
    expect(await screen.findByText("Every block is up to date: nothing had to run.")).toBeInTheDocument();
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
    [false, 0],
    [true, 1],
  ])("opens a block after saving unsaved changes (unsaved: %s)", async (dirty, saves) => {
    const { result } = renderActions();
    const go = vi.fn();
    act(() => result.current.actions.open("predict_1", canvasAt(dirty), go));
    await waitFor(() => expect(go).toHaveBeenCalledWith("predict_1"));
    expect(sent("/pipeline/versions")).toHaveLength(saves);
    expect(sent("/pipeline/runs")).toHaveLength(0);
    expect(screen.queryByText("Saved as canvas v4 before opening the block.") !== null).toBe(dirty);
  });
});
