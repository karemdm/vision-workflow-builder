// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SRC_ROOT, readText } from "../helpers/files";

/** The editing styles of the workflow editor. */
const edit = readText(SRC_ROOT, "styles/workflow-edit.css");

describe("workflow editor styles (design reviews of #93 and #98)", () => {
  it.each([
    ["Shift+click on the canvas never selects page text", /\.wf-canvas \{\s*user-select: none;/],
    ["a More menu is drawn fixed above the page, so a scrolling list never clips it (#347)", /\.wf-more__menu \{\s*position: fixed;\s*z-index: var\(--z-popover\);/],
    ["a More menu item opened by a mouse click shows its focus", /\.wf-more__item:hover,\s*\.wf-more__item:focus \{\s*background: var\(--bg-hover\);/],
    ["palette tooltips in a dialog are never wider than their row", /\.wf-palette \.tooltip--bottom-start \{\s*max-width: 100%;/],
  ])("%s", (_rule, pattern) => {
    expect(edit).toMatch(pattern);
  });

  it("gives the wide dialog (keyboard shortcuts) a wide token width, wider than a plain dialog", () => {
    expect(readText(SRC_ROOT, "styles/dialog.css")).toMatch(/\.dialog--wide \{\s*width: min\(100%, var\(--dialog-w-wide\)\);/);
    const tokens = readText(SRC_ROOT, "styles/tokens.css");
    const width = (name: string) => Number(new RegExp(`--${name}: (\\d+)px;`).exec(tokens)?.[1]);
    expect(width("dialog-w-wide")).toBeGreaterThanOrEqual(width("dialog-w") + 160);
  });

  it("pins the head of a full-screen sheet and gives its footer buttons the whole width (#350)", () => {
    const dialog = readText(SRC_ROOT, "styles/dialog.css");
    expect(dialog).toMatch(/\.dialog--fullscreen \.dialog__head \{\s*position: sticky;\s*top: 0;/);
    expect(dialog).toMatch(/\.dialog--fullscreen \.dialog__footer > \* \{\s*flex: 1 1 100%;/);
  });

  it("drops the native button look of a button styled as a link (the Show the others toggle)", () => {
    expect(readText(SRC_ROOT, "styles/base.css")).toMatch(/\.link \{[^}]*padding: 0;\s*background: none;\s*border: 0;\s*font: inherit;/);
  });
});
