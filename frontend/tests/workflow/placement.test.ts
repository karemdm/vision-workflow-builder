import { describe, expect, it } from "vitest";
import { freeSpot, snap } from "../../src/workflow/placement";
import { CATALOG, block, node, workflowDocument } from "../helpers/workflow";

describe("snap and freeSpot", () => {
  it("snaps to the 8-unit grid", () => {
    expect(snap({ x: 13, y: -3 })).toEqual({ x: 16, y: -0 });
  });

  it.each([
    ["is free", { x: 300, y: 2 }, { x: 304, y: 0 }],
    ["sits flush against a block", { x: 248, y: 2 }, { x: 272, y: 0 }],
    ["starts on a block", { x: 2, y: 1 }, { x: 0, y: 168 }],
    ["only overlaps a block's box", { x: 100, y: 100 }, { x: 104, y: 152 }],
  ])("keeps a spot that %s one grid step clear of the other blocks' boxes, as near as it can", (_case, point, spot) => {
    // NMS at (0, 0) is 240 × 128 units: a new NMS goes to the nearest 24-unit step whose box keeps 24 units from that
    // one, so it stays near the wished spot instead of drifting down and right (below wins a tie with above).
    const single = workflowDocument([node("a", "nms@1", { ui: { position: { x: 0, y: 0 } } })]);
    expect(freeSpot(single, CATALOG, point, block())).toEqual(spot);
  });
});
