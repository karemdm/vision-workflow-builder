import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { activityKeys, type ActivityPages } from "../../src/activity/useActivities";
import { useActivityEvents } from "../../src/activity/useActivityEvents";
import { activity, page } from "../helpers/api";
import { emitFrame } from "../helpers/live";

/**
 * Mounts the hook with a fresh query client.
 * @returns The client and the render result.
 */
function mount() {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const view = renderHook(() => useActivityEvents(), { wrapper });
  return { client, view };
}

describe("useActivityEvents", () => {
  it("refreshes the lists on a state change while mounted, not on a log line", () => {
    const { client, view } = mount();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    emitFrame("activity.log", { activity_id: "a1", data: {} });
    expect(invalidate).not.toHaveBeenCalled();
    emitFrame("activity.done", { activity_id: "a1", data: {} });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: activityKeys.all });
    view.unmount();
    emitFrame("activity.done", { activity_id: "a1", data: {} });
    expect(invalidate).toHaveBeenCalledTimes(1);
  });

  it("writes progress into the loaded item and keeps its message when the event has none", () => {
    const { client } = mount();
    const pages: ActivityPages = {
      pages: [page([activity({ id: "a1", message: "epoch 1" }), activity({ id: "a2", progress: 0.1 })])],
      pageParams: [null],
    };
    client.setQueryData(activityKeys.section("running"), pages);
    emitFrame("activity.progress", { activity_id: "a1", data: { progress: 0.5, message: "" } });
    const items = client.getQueryData<ActivityPages>(activityKeys.section("running"))?.pages[0]?.items;
    expect(items?.map((item) => [item.progress, item.message])).toEqual([
      [0.5, "epoch 1"],
      [0.1, ""],
    ]);
  });
});
