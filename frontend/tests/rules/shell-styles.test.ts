// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SRC_ROOT, readText } from "../helpers/files";

/** The shell styles (top bar, sidebar, bottom bar). */
const layout = readText(SRC_ROOT, "styles/layout.css");

describe("shell styles (design re-check of #98)", () => {
  it.each([
    ["the project switcher may shrink", /\.topbar__project \{\s*min-width: 0;/],
    ["a long project name ends with an ellipsis", /\.topbar__project-name \{\s*overflow: hidden;\s*white-space: nowrap;\s*text-overflow: ellipsis;/],
    ["the brand, the chevron and the actions keep their size", /\.topbar__brand,\s*\.topbar__chevron,\s*\.topbar__actions \{\s*flex-shrink: 0;/],
  ])("the top bar fits a 375 px phone: %s", (_rule, pattern) => {
    expect(layout).toMatch(pattern);
  });
});
