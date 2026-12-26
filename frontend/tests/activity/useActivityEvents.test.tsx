import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { onActivitySignal } from "../../src/activity/activityEventBus";
import { activityKeys, type ActivityPages } from "../../src/activity/useActivities";
import { browserEventStream, useActivityEvents, type EventStream } from "../../src/activity/useActivityEvents";
import { activity, page } from "../helpers/api";

/** A fake event stream that tests can fire events on. */
class FakeStream implements EventStream {
  readonly listeners = new Map<string, ((event: MessageEvent<string>) => void)[]>();
  readonly url: string;
  closed = false;

  constructor(url: string) {
    this.url = url;
  }

  addEventListener(type: string, listener: (event: MessageEvent<string>) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
  }

  close(): void {
    this.closed = true;
  }

  fire(type: string, data: unknown): void {
    const event = new MessageEvent(type, { data: JSON.stringify(data) });
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

/**
 * Mounts the hook with a fake stream and a fresh query client.
 * @returns The stream, the client and the render result.
 */
function mount() {
  const client = new QueryClient();
  const stream = new FakeStream("");
  const open = vi.fn((url: string) => Object.assign(stream, { url }));
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const view = renderHook(() => useActivityEvents(open), { wrapper });
  return { client, stream, view };
}

describe("useActivityEvents", () => {
  it("listens to the server events and refreshes the lists on a state change", () => {
    const { client, stream } = mount();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    expect(stream.url).toBe("/api/v1/events");
    stream.fire("activity.done", {});
    expect(invalidate).toHaveBeenCalledWith({ queryKey: activityKeys.all });
  });

  it("writes progress into the loaded item and keeps its message when the event has none", () => {
    const { client, stream } = mount();
    const pages: ActivityPages = {
      pages: [page([activity({ id: "a1", message: "epoch 1" }), activity({ id: "a2", progress: 0.1 })])],
      pageParams: [null],
    };
    client.setQueryData(activityKeys.section("running"), pages);
    stream.fire("activity.progress", { activity_id: "a1", data: { progress: 0.5, message: "" } });
    const items = client.getQueryData<ActivityPages>(activityKeys.section("running"))?.pages[0]?.items;
    expect(items?.map((item) => [item.progress, item.message])).toEqual([
      [0.5, "epoch 1"],
      [0.1, ""],
    ]);
  });

  it.each(["activity.done", "activity.progress", "activity.log"])("passes %s on to the screens that follow one run", (type) => {
    const { stream } = mount();
    const listener = vi.fn();
    const stop = onActivitySignal(listener);
    stream.fire(type, { activity_id: "r1", data: { progress: 0.5, message: "" } });
    stop();
    expect(listener).toHaveBeenCalledWith({ type, activityId: "r1" });
  });

  it("closes the stream on unmount", () => {
    const { stream, view } = mount();
    view.unmount();
    expect(stream.closed).toBe(true);
  });
});

describe("browserEventStream", () => {
  it("returns null where the browser has no EventSource", () => {
    vi.stubGlobal("EventSource", undefined);
    expect(browserEventStream("/x")).toBeNull();
  });

  it("opens an EventSource where there is one", () => {
    vi.stubGlobal("EventSource", FakeStream);
    expect(browserEventStream("/x")).toMatchObject({ url: "/x" });
  });
});
