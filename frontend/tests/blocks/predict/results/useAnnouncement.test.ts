import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ANNOUNCE_EVERY_MS, useAnnouncement } from "../../../../src/blocks/predict/results/useAnnouncement";

afterEach(() => {
  vi.useRealTimers();
});

describe("useAnnouncement", () => {
  it("says the first change at once, then at most once per interval, and a change of state at once", () => {
    vi.useFakeTimers();
    const view = renderHook(({ text, state }) => useAnnouncement(text, state), {
      initialProps: { text: "0 of 10 done", state: "running" },
    });
    expect(view.result.current).toBe("0 of 10 done");
    view.rerender({ text: "1 of 10 done", state: "running" });
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(view.result.current).toBe("1 of 10 done");
    view.rerender({ text: "2 of 10 done", state: "running" });
    view.rerender({ text: "3 of 10 done", state: "running" });
    act(() => {
      vi.advanceTimersByTime(ANNOUNCE_EVERY_MS - 1);
    });
    expect(view.result.current).toBe("1 of 10 done");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(view.result.current).toBe("3 of 10 done");
    view.rerender({ text: "4 of 10 done", state: "cancelled" });
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(view.result.current).toBe("4 of 10 done");
  });
});
