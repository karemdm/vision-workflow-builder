import { describe, expect, it } from "vitest";
import { boundingBox, nearestFree, snap } from "../../src/graph/placement";

/** A block box of 240 × 128 units at the origin (an NMS block). */
const TAKEN = { x: 0, y: 0, width: 240, height: 128 };

describe("snap and nearestFree", () => {
  it("snaps to the 8-unit grid", () => {
    expect(snap({ x: 13, y: -3 })).toEqual({ x: 16, y: -0 });
  });

  it.each([
    ["is free", { x: 300, y: 2 }, { x: 304, y: 0 }],
    ["sits flush against a block", { x: 248, y: 2 }, { x: 272, y: 0 }],
    ["starts on a block", { x: 2, y: 1 }, { x: 0, y: 168 }],
    ["only overlaps a block's box", { x: 100, y: 100 }, { x: 104, y: 152 }],
  ])("keeps a spot that %s one grid step clear of the other boxes, as near as it can", (_case, point, spot) => {
    // A new 240 × 128 box goes to the nearest 24-unit step whose box keeps 24 units from the taken one, so it stays
    // near the wished spot instead of drifting down and right (below wins a tie with above).
    expect(nearestFree([TAKEN], point, { width: 240, height: 128 })).toEqual(spot);
  });

  it("walks down and right past the search range until the box is free", () => {
    const wall = { x: -2000, y: -2000, width: 4000, height: 4000 };
    expect(nearestFree([wall], { x: 0, y: 0 }, { width: 10, height: 10 })).toEqual({ x: 2040, y: 2040 });
  });
});

describe("boundingBox", () => {
  it("finds the smallest box around boxes", () => {
    expect(boundingBox([TAKEN, { x: 300, y: -40, width: 100, height: 50 }])).toEqual({ x: 0, y: -40, width: 400, height: 168 });
  });
});
