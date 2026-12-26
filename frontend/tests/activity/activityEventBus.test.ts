import { describe, expect, it, vi } from "vitest";
import { activityOfFrame, emitActivitySignal, onActivitySignal } from "../../src/activity/activityEventBus";

describe("activityEventBus", () => {
  it("passes each event to the listeners until they stop following", () => {
    const listener = vi.fn();
    const stop = onActivitySignal(listener);
    emitActivitySignal({ type: "activity.log", activityId: "r1" });
    stop();
    emitActivitySignal({ type: "activity.log", activityId: "r2" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith({ type: "activity.log", activityId: "r1" });
  });

  it.each([
    ['{"activity_id":"r1","data":{}}', "r1"],
    ['{"data":{}}', null],
    ["null", null],
    ["not json", null],
  ])("reads the activity of the frame %s", (raw, expected) => {
    expect(activityOfFrame(raw)).toBe(expected);
  });
});
