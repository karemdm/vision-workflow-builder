import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emitActivitySignal } from "../../src/activity/activityEventBus";
import { LIVE_REFRESH_MS, runKeys, useRunLive } from "../../src/predict/useRunDetail";

/**
 * Mounts the live hook for run "r1" with a fresh query client.
 * @returns The client's invalidate spy and the render result.
 */
function mount() {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, "invalidateQueries").mockResolvedValue();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const view = renderHook(() => useRunLive("r1"), { wrapper });
  return { invalidate, view };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("useRunDetail", () => {
  it("keys every query of a run under the run, filters and cursor included", () => {
    expect(runKeys.results("r1", { status: "failed" }, "c2")).toEqual(["predict", "run", "r1", "results", "failed", "", "c2"]);
    expect(runKeys.summary("r1").slice(0, 3)).toEqual(runKeys.all("r1"));
  });

  it("refreshes the run once per interval for its own events and resyncs, never for other runs", () => {
    vi.useFakeTimers();
    const { invalidate } = mount();
    emitActivitySignal({ type: "activity.log", activityId: "r2" });
    vi.advanceTimersByTime(LIVE_REFRESH_MS);
    expect(invalidate).not.toHaveBeenCalled();
    emitActivitySignal({ type: "activity.log", activityId: "r1" });
    emitActivitySignal({ type: "activity.progress", activityId: "r1" });
    vi.advanceTimersByTime(LIVE_REFRESH_MS);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: runKeys.all("r1") });
    emitActivitySignal({ type: "resync", activityId: null });
    vi.advanceTimersByTime(LIVE_REFRESH_MS);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it("stops following and drops a pending refresh on unmount", () => {
    vi.useFakeTimers();
    const { invalidate, view } = mount();
    emitActivitySignal({ type: "activity.log", activityId: "r1" });
    view.unmount();
    vi.advanceTimersByTime(LIVE_REFRESH_MS);
    emitActivitySignal({ type: "activity.log", activityId: "r1" });
    vi.advanceTimersByTime(LIVE_REFRESH_MS);
    expect(invalidate).not.toHaveBeenCalled();
  });
});
