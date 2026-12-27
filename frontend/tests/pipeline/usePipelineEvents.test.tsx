import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RECONNECTED_EVENT, RESYNC_EVENT, readLiveFrame } from "../../src/common/live/liveBus";
import type { PipelineState } from "../../src/pipeline/pipelineStateApi";
import { pipelineKeys, useBlockState } from "../../src/pipeline/usePipeline";
import {
  BLOCK_RUN_UPDATED,
  PIPELINE_REFRESH_MS,
  PIPELINE_RUN_UPDATED,
  PIPELINE_SAVED,
  applyBlockRunTick,
  usePipelineEvents,
} from "../../src/pipeline/usePipelineEvents";
import pipelineEvents from "../fixtures/pipeline-events.json";
import { emitFrame } from "../helpers/live";
import { PIPELINE_STATE } from "../helpers/pipeline";

/** The contract frames of 13 §7.3, by event type. */
const FRAMES: Record<string, unknown> = pipelineEvents;

/** A query client holding the block states of project "demo" that never refetches by itself. */
function seededClient(): QueryClient {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
  client.setQueryData(pipelineKeys.state("demo"), PIPELINE_STATE);
  return client;
}

/** Wraps a tree in the given query client. */
const withClient = (client: QueryClient) =>
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };

/**
 * Mounts the events hook of project "demo" with an invalidate spy.
 * @returns The client, the spy and the render result.
 */
function mount() {
  const client = seededClient();
  const invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
  const view = renderHook(() => usePipelineEvents("demo"), { wrapper: withClient(client) });
  return { client, invalidate, view };
}

/** A canvas node that counts its renders. */
function Node({ blockId, onRender }: { blockId: string; onRender: (blockId: string) => void }) {
  const { data } = useBlockState("demo", blockId);
  onRender(blockId);
  return <span>{data?.progress ?? "-"}</span>;
}

/** The canvas of project "demo": follows the events and shows two nodes. */
function Canvas({ onRender }: { onRender: (blockId: string) => void }) {
  usePipelineEvents("demo");
  return (
    <>
      <Node blockId="import_1" onRender={onRender} />
      <Node blockId="predict_1" onRender={onRender} />
    </>
  );
}

/** The query keys the spy was asked to invalidate. */
const invalidated = (spy: ReturnType<typeof mount>["invalidate"]) => spy.mock.calls.map(([filters]) => filters?.queryKey);

afterEach(() => {
  vi.useRealTimers();
});

describe("usePipelineEvents", () => {
  it("re-renders only the node of the block a tick is about", async () => {
    const client = seededClient();
    const renders: Record<string, number> = {};
    const onRender = (blockId: string) => {
      renders[blockId] = (renders[blockId] ?? 0) + 1;
    };
    render(<Canvas onRender={onRender} />, { wrapper: withClient(client) });
    const before = { ...renders };
    act(() => emitFrame(BLOCK_RUN_UPDATED, FRAMES[BLOCK_RUN_UPDATED]));
    await waitFor(() => expect(screen.getByText("0.5")).toBeInTheDocument());
    expect(renders).toEqual({ import_1: before.import_1, predict_1: (before.predict_1 ?? 0) + 1 });
    expect(client.getQueryData<PipelineState>(pipelineKeys.state("demo"))?.blocks.predict_1).toMatchObject({
      state: "running",
      progress: 0.5,
      eta_seconds: 20,
      active_run_id: "br_2",
    });
  });

  it("reloads once per interval what the events of its project made out of date", () => {
    vi.useFakeTimers();
    const { invalidate } = mount();
    emitFrame(PIPELINE_RUN_UPDATED, { data: { project_id: "other", pipeline_run_id: "pr_9", state: "done" } });
    vi.advanceTimersByTime(PIPELINE_REFRESH_MS);
    expect(invalidate).not.toHaveBeenCalled();
    emitFrame(BLOCK_RUN_UPDATED, FRAMES[BLOCK_RUN_UPDATED]);
    emitFrame(PIPELINE_RUN_UPDATED, FRAMES[PIPELINE_RUN_UPDATED]);
    vi.advanceTimersByTime(PIPELINE_REFRESH_MS - 1);
    expect(invalidate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(invalidated(invalidate)).toEqual([pipelineKeys.state("demo")]);
    invalidate.mockClear();
    emitFrame(PIPELINE_SAVED, FRAMES[PIPELINE_SAVED]);
    vi.advanceTimersByTime(PIPELINE_REFRESH_MS);
    expect(invalidated(invalidate)).toEqual([pipelineKeys.version("demo", null), pipelineKeys.versions("demo")]);
  });

  it.each([RESYNC_EVENT, RECONNECTED_EVENT])("reloads the states and versions after %s (a gap in the stream)", (type) => {
    vi.useFakeTimers();
    const { invalidate } = mount();
    emitFrame(type);
    vi.advanceTimersByTime(PIPELINE_REFRESH_MS);
    expect(invalidated(invalidate)).toEqual([
      pipelineKeys.state("demo"),
      pipelineKeys.version("demo", null),
      pipelineKeys.versions("demo"),
    ]);
  });

  it("stops following and drops a pending reload on unmount", () => {
    vi.useFakeTimers();
    const { invalidate, view } = mount();
    emitFrame(PIPELINE_RUN_UPDATED, FRAMES[PIPELINE_RUN_UPDATED]);
    view.unmount();
    vi.advanceTimersByTime(PIPELINE_REFRESH_MS);
    emitFrame(PIPELINE_RUN_UPDATED, FRAMES[PIPELINE_RUN_UPDATED]);
    vi.advanceTimersByTime(PIPELINE_REFRESH_MS);
    expect(invalidate).not.toHaveBeenCalled();
  });
});

describe("applyBlockRunTick", () => {
  it.each([
    ["a block the states do not hold", { data: { project_id: "demo", block_id: "ghost_1", state: "running" } }],
    ["a tick that names no block", { data: { project_id: "demo", state: "running" } }],
  ])("leaves the states as they are for %s", (_name, frame) => {
    const client = seededClient();
    applyBlockRunTick(client, "demo", readLiveFrame(BLOCK_RUN_UPDATED, JSON.stringify(frame)));
    expect(client.getQueryData(pipelineKeys.state("demo"))).toBe(PIPELINE_STATE);
  });

  it("clears progress and time left when the tick has none, and ignores a project with no states", () => {
    const client = seededClient();
    const frame = { data: { project_id: "demo", block_id: "predict_1", state: "done", progress: null } };
    applyBlockRunTick(client, "demo", readLiveFrame(BLOCK_RUN_UPDATED, JSON.stringify(frame)));
    applyBlockRunTick(client, "empty", readLiveFrame(BLOCK_RUN_UPDATED, JSON.stringify(frame)));
    expect(client.getQueryData<PipelineState>(pipelineKeys.state("demo"))?.blocks.predict_1).toMatchObject({
      state: "done",
      progress: null,
      eta_seconds: null,
    });
    expect(client.getQueryData(pipelineKeys.state("empty"))).toBeUndefined();
  });
});
