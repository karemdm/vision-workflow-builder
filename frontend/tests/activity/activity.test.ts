import { describe, expect, it } from "vitest";
import { ACTIVITY_SECTIONS, attentionCount } from "../../src/activity/activity";

describe("activity", () => {
  it("has the four sections in order", () => {
    expect(ACTIVITY_SECTIONS.map((section) => section.id)).toEqual(["running", "waiting", "done", "interrupted"]);
  });

  it("counts jobs that need attention, not finished ones", () => {
    expect(attentionCount({ running: 0, waiting: 0, done: 3, interrupted: 0 })).toBe(0);
    expect(attentionCount({ running: 1, waiting: 2, done: 9, interrupted: 1 })).toBe(4);
  });
});
