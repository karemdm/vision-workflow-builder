import { describe, expect, it, vi } from "vitest";
import { onActivityEvent } from "../../src/activity/activityEventBus";
import type { LiveListener } from "../../src/common/live/liveBus";
import { emitFrame } from "../helpers/live";

describe("activityEventBus", () => {
  it("follows the activity events of one run, and resyncs, until it stops following", () => {
    const listener = vi.fn<LiveListener>();
    const stop = onActivityEvent("r1", listener);
    emitFrame("activity.log", { activity_id: "r1" });
    emitFrame("activity.log", { activity_id: "r2" });
    emitFrame("block_run.updated", { activity_id: "r1" });
    emitFrame("resync");
    stop();
    emitFrame("activity.log", { activity_id: "r1" });
    expect(listener.mock.calls.map(([event]) => event.type)).toEqual(["activity.log", "resync"]);
  });

  it("follows the activity events of every run", () => {
    const listener = vi.fn();
    const stop = onActivityEvent(null, listener);
    emitFrame("activity.progress", { activity_id: "r1" });
    emitFrame("activity.done", { activity_id: "r2" });
    stop();
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
