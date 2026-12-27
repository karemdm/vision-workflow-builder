// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SRC_ROOT, readText } from "../helpers/files";

const tokens = readText(SRC_ROOT, "styles/tokens.css").replaceAll("\r\n", "\n");

/** Value of a custom property declared in a block of the file (without the trailing comment). */
function valueIn(block: string, name: string): string | undefined {
  return new RegExp(`${name}:\\s*([^;]+);`).exec(block)?.[1]?.trim();
}

/** The text of the coarse-pointer media query. */
const coarse = tokens.slice(tokens.indexOf("@media (pointer: coarse)"), tokens.indexOf("/* ====", tokens.indexOf("@media (pointer: coarse)")));

/** Density tokens of 12 section 3: [name, fine pointer, coarse pointer (same when not listed in the query)]. */
const DENSITY: [string, string, string][] = [
  ["--control-h", "32px", "44px"],
  ["--control-h-sm", "28px", "44px"],
  ["--row-h", "36px", "44px"],
  ["--bar-h", "40px", "48px"],
  ["--runs-strip-h", "32px", "40px"],
  ["--port-size", "12px", "16px"],
  ["--touch", "44px", "44px"],
  ["--border-width-strong", "2px", "2px"],
  ["--leading-sm", "20px", "20px"],
  ["--leading-md", "24px", "24px"],
  ["--leading-xl", "28px", "28px"],
  ["--leading-2xl", "32px", "32px"],
  ["--dur-fast", "120ms", "120ms"],
  ["--dur-base", "180ms", "180ms"],
  ["--dur-slow", "240ms", "240ms"],
];

describe("density tokens (12 section 3)", () => {
  it.each(DENSITY)("%s is %s on fine and %s on coarse pointers", (name, fine, coarseValue) => {
    expect(valueIn(tokens.slice(0, tokens.indexOf("@media (pointer: coarse)")), name)).toBe(fine);
    expect(valueIn(coarse, name) ?? fine).toBe(coarseValue);
  });

  it.each(["--shadow-raised", "--shadow-overlay"])("%s is a light and dark pair", (name) => {
    expect(valueIn(tokens, name)).toMatch(/light-dark\(/);
  });

  it("the retired --shadow-popover token is gone", () => {
    expect(tokens).not.toContain("--shadow-popover");
  });
});
