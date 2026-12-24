import { describe, expect, it } from "vitest";
import { savedPosition } from "../../src/workflow/graphModel";
import { needsLayout, tidyLayout } from "../../src/workflow/tidyLayout";
import { CATALOG, CHAIN, edge, node, workflowDocument } from "../helpers/workflow";

/** The position of each node. */
const positions = (document: typeof CHAIN) => Object.fromEntries(document.nodes.map((entry) => [entry.id, savedPosition(entry.ui)]));

describe("tidyLayout", () => {
  it("lays everything out left to right from the origin, on the grid", () => {
    const tidy = positions(tidyLayout(CHAIN, CATALOG));
    expect(tidy.f).toEqual({ x: 0, y: 0 });
    expect(tidy.s?.x).toBe(320);
    expect(tidy.n?.x).toBe(640);
    expect(Object.values(tidy).every((point) => point !== undefined && point.x % 8 === 0 && point.y % 8 === 0)).toBe(true);
  });

  it("lays out a selection only, keeping its top-left corner", () => {
    const placed = workflowDocument(
      [node("a", "nms@1", { ui: { position: { x: 400, y: 800 } } }), node("b", "nms@1", { ui: { position: { x: 0, y: 0 } } }), node("c", "nms@1", { ui: { x: 5, y: 5 } })],
      [edge("a", "b")],
    );
    const tidy = positions(tidyLayout(placed, CATALOG, new Set(["a", "b"])));
    expect([tidy.a, tidy.b, tidy.c]).toEqual([{ x: 0, y: 0 }, { x: 320, y: 0 }, { x: 5, y: 5 }]);
  });

  it("changes nothing for an empty document", () => {
    const empty = workflowDocument();
    expect(tidyLayout(empty, CATALOG)).toBe(empty);
  });
});

describe("needsLayout", () => {
  it("is true when a node has no position", () => {
    expect(needsLayout(CHAIN)).toBe(true);
    expect(needsLayout(tidyLayout(CHAIN, CATALOG))).toBe(false);
  });
});
