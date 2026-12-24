// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SRC_ROOT, readText } from "../helpers/files";

describe("tablet breakpoint", () => {
  it("sits between the phone and the desktop and takes its values from tokens", () => {
    const layout = readText(SRC_ROOT, "styles/layout.css");
    const block = /@media \(min-width: 640px\) and \(max-width: 1023px\) \{([\s\S]*?)\n\}/.exec(layout);
    expect(block, "tablet media query").not.toBeNull();
    const body = block?.[1] ?? "";
    expect(body).toContain("var(--sidebar-w-tablet)");
    expect(body).not.toMatch(/\d+px/);
    expect(readText(SRC_ROOT, "styles/tokens.css")).toMatch(/--sidebar-w-tablet:\s*\d+px/);
  });
});
