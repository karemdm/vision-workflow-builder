import { describe, expect, it } from "vitest";
import { LAYER_GAP, corner, tidyPositions } from "../../src/graph/tidyLayout";

/** Three 240 × 128 boxes. */
const BOXES = ["f", "s", "n"].map((id) => ({ id, width: 240, height: 128 }));

/** f → s → n, and a link to a node outside the boxes. */
const LINKS = [
  { source: "f", target: "s" },
  { source: "s", target: "n" },
  { source: "n", target: "gone" },
];

describe("tidyPositions", () => {
  it("lays boxes out left to right from the origin, one layer gap apart, on the grid", () => {
    const tidy = tidyPositions(BOXES, LINKS);
    expect(tidy.get("f")).toEqual({ x: 0, y: 0 });
    expect(tidy.get("s")?.x).toBe(240 + LAYER_GAP);
    expect(tidy.get("n")?.x).toBe(2 * (240 + LAYER_GAP));
    expect([...tidy.values()].every((point) => point.x % 8 === 0 && point.y % 8 === 0)).toBe(true);
  });

  it("puts the top-left corner of the group at the origin", () => {
    expect(corner([...tidyPositions(BOXES, LINKS, { x: 400, y: 800 }).values()])).toEqual({ x: 400, y: 800 });
  });

  it("gives nothing for no box", () => {
    expect(tidyPositions([], LINKS).size).toBe(0);
  });
});
