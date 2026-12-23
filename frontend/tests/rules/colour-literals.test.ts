// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SRC_ROOT, listFiles, readText } from "../helpers/files";

/** The only file allowed to hold colour values. */
const TOKENS_FILE = "styles/tokens.css";

/** Hex colours, colour functions and named colours used as values. */
const COLOUR_LITERAL =
  /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(|:\s*(?:white|black|red|green|blue|yellow|orange|purple|gray|grey|pink)\b/;

const checked = listFiles(SRC_ROOT).filter((path) => /\.(css|tsx?)$/.test(path) && path !== TOKENS_FILE);

/** Lines of a file that hold a colour literal. */
function colourLines(path: string): string[] {
  return readText(SRC_ROOT, path)
    .split("\n")
    .filter((line) => COLOUR_LITERAL.test(line));
}

describe("colour literals", () => {
  it("the pattern catches hex, functions and named colours", () => {
    expect(COLOUR_LITERAL.test("color: #fff;")).toBe(true);
    expect(COLOUR_LITERAL.test("background: rgb(0 0 0);")).toBe(true);
    expect(COLOUR_LITERAL.test("color: white;")).toBe(true);
    expect(COLOUR_LITERAL.test("color: var(--text);")).toBe(false);
  });

  it("the tokens file holds colours", () => {
    expect(colourLines(TOKENS_FILE).length).toBeGreaterThan(0);
  });

  it.each(checked)("src/%s has no colour literal", (path) => {
    expect(colourLines(path)).toEqual([]);
  });
});
