import { describe, expect, it } from "vitest";
import { blockHref, canvasHref, isFrameTab } from "../../src/stage/blockPaths";

describe("blockPaths", () => {
  it.each([
    [undefined, "/p/demo/blocks/import%201"],
    ["", "/p/demo/blocks/import%201"],
    ["results/runs/r1", "/p/demo/blocks/import%201/results/runs/r1"],
  ])("builds the block URL with tab %s", (tab, href) => {
    expect(blockHref("demo", "import 1", tab)).toBe(href);
  });

  it("builds the canvas URL with the block selected by node=", () => {
    expect(canvasHref("demo")).toBe("/p/demo/canvas");
    expect(canvasHref("demo", "import_1")).toBe("/p/demo/canvas?node=import_1");
  });

  it.each([
    ["parameters", true],
    ["files", true],
    ["results", false],
  ])("tells whether %s is a frame tab", (tab, frame) => {
    expect(isFrameTab(tab)).toBe(frame);
  });
});
