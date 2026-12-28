import { act, renderHook, screen, waitFor } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { pipelineKeys } from "../../src/pipeline/usePipeline";
import { useStopRun } from "../../src/pipeline/useStopRun";
import { requests } from "../helpers/api";
import { envelope } from "../helpers/data";
import { PIPELINE_STATE, installPipelineApi, type PipelineAnswers } from "../helpers/pipeline";
import { Providers } from "../helpers/render";

/** Renders the Stop action of project "demo" with the block states cached. */
function renderStop(answers: PipelineAnswers = {}) {
  installPipelineApi(answers);
  const view = renderHook(() => ({ stopper: useStopRun("demo"), client: useQueryClient() }), { wrapper: Providers });
  act(() => {
    view.result.current.client.setQueryData(pipelineKeys.state("demo"), PIPELINE_STATE);
  });
  return view;
}

describe("useStopRun", () => {
  it("stops the run, says it is stopping, refreshes the block states and calls back", async () => {
    const { result } = renderStop();
    const done = vi.fn();
    act(() => result.current.stopper.stop("pr_1", done));
    expect(await screen.findByText("Stopping the run. Finished blocks keep their outputs.")).toBeInTheDocument();
    expect(done).toHaveBeenCalledOnce();
    expect(requests.filter((request) => request.method === "POST").map((request) => request.url.pathname)).toEqual(["/api/v1/projects/demo/pipeline/runs/pr_1/cancel"]);
    expect(result.current.client.getQueryState(pipelineKeys.state("demo"))?.isInvalidated).toBe(true);
  });

  it("keeps why a stop was refused, refreshes the states anyway, and forgets it on reset", async () => {
    const { result } = renderStop({ stop: () => envelope(409, "pipeline_run_finished") });
    const done = vi.fn();
    act(() => result.current.stopper.stop("pr_1", done));
    await waitFor(() => expect(result.current.stopper.failure).not.toBeNull());
    expect(done).not.toHaveBeenCalled();
    expect(result.current.client.getQueryState(pipelineKeys.state("demo"))?.isInvalidated).toBe(true);
    act(() => result.current.stopper.reset());
    await waitFor(() => expect(result.current.stopper.failure).toBeNull());
  });
});
