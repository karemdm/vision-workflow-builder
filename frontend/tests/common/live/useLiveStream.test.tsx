import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RECONNECTED_EVENT, onLiveEvent, type LiveListener } from "../../../src/common/live/liveBus";
import { browserEventStream, useLiveStream, type EventStream } from "../../../src/common/live/useLiveStream";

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

  fire(type: string, data: unknown = {}): void {
    const event = new MessageEvent(type, { data: JSON.stringify(data) });
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }
}

const TYPES = ["activity.done", "block_run.updated"];

/**
 * Mounts the stream with a fake event stream and follows every event of the bus.
 * @returns The stream, the bus listener and the render result.
 */
function mount() {
  const stream = new FakeStream("");
  const open = vi.fn((url: string) => Object.assign(stream, { url }));
  const listener = vi.fn<LiveListener>();
  const stop = onLiveEvent({}, listener);
  const view = renderHook(() => useLiveStream(TYPES, open));
  return { stream, listener, view, stop };
}

describe("useLiveStream", () => {
  it("opens the one server stream and passes the events of its types to the bus", () => {
    const { stream, listener, stop } = mount();
    expect(stream.url).toBe("/api/v1/events");
    stream.fire("activity.done", { activity_id: "r1", data: {} });
    stream.fire("block_run.updated", { activity_id: null, data: { project_id: "demo", block_id: "b1" } });
    stream.fire("other.event", {});
    stop();
    expect(listener.mock.calls.map(([event]) => [event.type, event.activityId, event.blockId])).toEqual([
      ["activity.done", "r1", null],
      ["block_run.updated", null, "b1"],
    ]);
  });

  it("tells the bus when the stream opens again, not when it first opens", () => {
    const { stream, listener, stop } = mount();
    stream.fire("open");
    expect(listener).not.toHaveBeenCalled();
    stream.fire("open");
    stop();
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ type: RECONNECTED_EVENT, projectId: null }));
  });

  it("closes the stream on unmount", () => {
    const { stream, view, stop } = mount();
    view.unmount();
    stop();
    expect(stream.closed).toBe(true);
  });

  it("does nothing where no stream can be opened", () => {
    expect(() => renderHook(() => useLiveStream(TYPES, () => null)).unmount()).not.toThrow();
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
