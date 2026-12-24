// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SRC_ROOT, readText } from "../helpers/files";

/** The editing styles of the workflow editor. */
const edit = readText(SRC_ROOT, "styles/workflow-edit.css");

describe("workflow editor styles (design review of #93)", () => {
  it.each([
    ["Shift+click on the canvas never selects page text", /\.wf-canvas \{\s*user-select: none;/],
    ["a More menu item opened by a mouse click shows its focus", /\.wf-more__item:hover,\s*\.wf-more__item:focus \{\s*background: var\(--bg-hover\);/],
    ["palette tooltips in a dialog are never wider than their row", /\.wf-palette \.tooltip--bottom-start \{\s*max-width: 100%;/],
  ])("%s", (_rule, pattern) => {
    expect(edit).toMatch(pattern);
  });

  it("gives the wide dialog (keyboard shortcuts) a token width", () => {
    expect(readText(SRC_ROOT, "styles/dialog.css")).toMatch(/\.dialog--wide \{\s*width: min\(100%, var\(--measure\)\);/);
  });
});
