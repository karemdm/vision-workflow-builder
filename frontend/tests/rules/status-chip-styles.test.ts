// @vitest-environment node
import { describe, expect, it } from "vitest";
import { STATE_TOKENS } from "../../src/common/status/StatusChip";
import { SRC_ROOT, readText } from "../helpers/files";

/** The design tokens, which define every state pair. */
const tokens = readText(SRC_ROOT, "styles/tokens.css");

/** The state chip styles (12 section 1.6). */
const styles = readText(SRC_ROOT, "common/status/StatusChip.css");

describe("state chip styles", () => {
  it.each(STATE_TOKENS)("the %s token paints the chip with its state colours", (token) => {
    const rule = new RegExp(`\\.status-chip--${token} \\{ color: var\\(--state-${token}-fg\\); background: var\\(--state-${token}-bg\\); \\}`);
    expect(styles).toMatch(rule);
    expect(tokens).toContain(`--state-${token}-fg:`);
    expect(tokens).toContain(`--state-${token}-bg:`);
  });

  it("the icon stops turning when the user asks for reduced motion", () => {
    expect(styles).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.status-chip__icon--spin \{/);
  });
});
