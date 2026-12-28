import { act, renderHook, waitFor } from "@testing-library/react";
import { useQueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import {
  RUNS_PAGE_SIZE,
  runFileKeys,
  runTotals,
  useBlockRunsPage,
  useClearAllTemporary,
  useProjectStorage,
  useRunDependents,
  useRunFileAction,
  useRunPager,
  useRunTotals,
  useRunsFollowState,
} from "../../src/pipeline/useBlockRuns";
import { pipelineKeys } from "../../src/pipeline/usePipeline";
import { requests } from "../helpers/api";
import { Providers } from "../helpers/render";
import { installRunFilesApi, runPage, runRow, type RunFilesAnswers } from "../helpers/runFiles";

/** Renders a hook with the query client over the fake run files routes. */
function renderWithClient<T>(hook: () => T, answers: RunFilesAnswers = {}) {
  installRunFilesApi(answers);
  return renderHook(() => ({ value: hook(), client: useQueryClient() }), { wrapper: Providers });
}

/** Whether a query of the client is marked stale. */
const invalidated = (client: ReturnType<typeof useQueryClient>, key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated === true;

describe("runFileKeys and runTotals", () => {
  it("keeps every key below the project's pipeline key, so a project reload reaches them", () => {
    const keys = [runFileKeys.page("demo", "b", null), runFileKeys.all("demo", "*"), runFileKeys.storage("demo"), runFileKeys.dependents("demo", "br1")];
    expect(keys.every((key) => key.slice(0, 2).join() === pipelineKeys.project("demo").join())).toBe(true);
  });

  it("adds every run of a block and keeps only finished runs with temporary files as clearable", () => {
    const finished = runRow({ id: "a", bytes_input: 1, bytes_output: 2, bytes_tmp: 10 });
    const running = runRow({ id: "b", state: "running", bytes_input: 0, bytes_output: 0, bytes_tmp: 5 });
    const empty = runRow({ id: "c", bytes_input: 0, bytes_output: 0, bytes_tmp: 0 });
    const totals = runTotals([finished, running, empty]);
    expect(totals).toMatchObject({ bytes: 18, clearableBytes: 10 });
    expect(totals.clearable.map((run) => run.id)).toEqual(["a"]);
  });
});

describe("run files queries", () => {
  it("reads one page of a block's history, ten rows at a time", async () => {
    const { result } = renderWithClient(() => useBlockRunsPage("demo", "predict_1", null), { runs: () => runPage([runRow()]) });
    await waitFor(() => expect(result.current.value.data?.items).toHaveLength(1));
    expect(requests[0]?.url.searchParams.get("limit")).toBe(String(RUNS_PAGE_SIZE));
  });

  it("reads the totals of a block and the project's disk use", async () => {
    const storage = { bytes_input: 1, bytes_output: 2, bytes_tmp: 3, bytes_items: 4 };
    const { result } = renderWithClient(() => ({ totals: useRunTotals("demo", "predict_1"), storage: useProjectStorage("demo") }), { runs: () => runPage([runRow({ bytes_tmp: 7 })]), storage });
    await waitFor(() => expect(result.current.value.totals.data?.clearableBytes).toBe(7));
    await waitFor(() => expect(result.current.value.storage.data).toEqual(storage));
  });

  it("reads dependents only while a run is asked for", async () => {
    installRunFilesApi({ dependents: [{ block_run_id: "x", block_id: "eval_1", kind: "block" }] });
    const { result, rerender } = renderHook(({ runId }: { runId: string | null }) => useRunDependents("demo", runId), { wrapper: Providers, initialProps: { runId: null as string | null } });
    expect(result.current.fetchStatus).toBe("idle");
    expect(requests).toHaveLength(0);
    rerender({ runId: "br1" });
    await waitFor(() => expect(result.current.data).toHaveLength(1));
  });
});

describe("run files mutations", () => {
  it("removes files of a run, then reloads the run rows and the block states", async () => {
    const { result } = renderWithClient(() => useRunFileAction("demo"));
    act(() => {
      result.current.client.setQueryData(pipelineKeys.state("demo"), { blocks: {} });
      result.current.client.setQueryData(runFileKeys.storage("demo"), {});
    });
    let after: Awaited<ReturnType<typeof result.current.value.mutateAsync>> | undefined;
    await act(async () => {
      after = await result.current.value.mutateAsync({ run: runRow(), action: "delete-output" });
    });
    expect(after?.state).toBe("output_removed");
    expect(invalidated(result.current.client, pipelineKeys.state("demo"))).toBe(true);
    expect(invalidated(result.current.client, runFileKeys.storage("demo"))).toBe(true);
  });

  it("clears the temporary files of several runs one after the other and sums what it freed", async () => {
    const { result } = renderWithClient(() => useClearAllTemporary("demo"));
    let freed = 0;
    await act(async () => {
      freed = await result.current.value.mutateAsync([runRow({ id: "a", bytes_tmp: 10 }), runRow({ id: "b", bytes_tmp: 5 })]);
    });
    expect(freed).toBe(15);
    expect(requests.map((request) => request.url.pathname.split("/").slice(-3).join("/"))).toEqual(["a/files/clear-tmp", "b/files/clear-tmp"]);
  });
});

describe("useRunsFollowState", () => {
  it("reloads the run rows when the block state changes, not when it first becomes known", () => {
    const { result, rerender } = renderHook(
      ({ signature }: { signature: string | undefined }) => {
        useRunsFollowState("demo", signature);
        return useQueryClient();
      },
      { wrapper: Providers, initialProps: { signature: undefined as string | undefined } },
    );
    act(() => {
      result.current.setQueryData(runFileKeys.storage("demo"), {});
    });
    rerender({ signature: "done" });
    rerender({ signature: "done" });
    expect(invalidated(result.current, runFileKeys.storage("demo"))).toBe(false);
    rerender({ signature: "running" });
    expect(invalidated(result.current, runFileKeys.storage("demo"))).toBe(true);
  });
});

describe("useRunPager", () => {
  it("moves to the next page with its offset and back to the first", () => {
    const { result } = renderHook(() => useRunPager());
    expect(result.current).toMatchObject({ cursor: null, offset: 0, hasPrevious: false });
    act(() => result.current.next("c2", 10));
    expect(result.current).toMatchObject({ cursor: "c2", offset: 10, hasPrevious: true });
    act(() => result.current.next("c3", 10));
    expect(result.current).toMatchObject({ cursor: "c3", offset: 20 });
    act(() => result.current.previous());
    expect(result.current).toMatchObject({ cursor: "c2", offset: 10 });
  });
});
