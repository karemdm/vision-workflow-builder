import { describe, expect, it } from "vitest";
import { ACTIVITY_SECTIONS, EMPTY_ACTIVITY, activeJobCount } from "../../src/activity/activity";

describe("activity", () => {
  it("has the four sections in order", () => {
    expect(ACTIVITY_SECTIONS.map((section) => section.id)).toEqual(["running", "waiting", "done", "interrupted"]);
  });

  it("counts jobs that need attention, not finished ones", () => {
    expect(activeJobCount(EMPTY_ACTIVITY)).toBe(0);
    expect(activeJobCount({ running: 1, waiting: 2, done: 9, interrupted: 1 })).toBe(4);
  });
});
