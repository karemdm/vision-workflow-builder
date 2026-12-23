// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SRC_ROOT, listFiles, readText } from "../helpers/files";

/** JSX text with letters between tags, and accessible attributes given a literal string. */
const HARD_CODED = [/>\s*[A-Za-z][^<>{}]*</, /\b(?:aria-label|title|placeholder|alt|label)="[^"]*[A-Za-z][^"]*"/];

const components = listFiles(SRC_ROOT).filter((path) => path.endsWith(".tsx"));

/** Lines of a component with a hard-coded UI string. */
function hardCodedLines(path: string): string[] {
  return readText(SRC_ROOT, path)
    .split("\n")
    .filter((line) => !line.trim().startsWith("*") && !line.trim().startsWith("//"))
    .filter((line) => HARD_CODED.some((pattern) => pattern.test(line)));
}

describe("no hard-coded UI strings", () => {
  it("the patterns catch text and attributes", () => {
    expect(HARD_CODED.some((pattern) => pattern.test("<p>Hello</p>"))).toBe(true);
    expect(HARD_CODED.some((pattern) => pattern.test('<a aria-label="Close">'))).toBe(true);
    expect(HARD_CODED.some((pattern) => pattern.test("<p>{t('x')}</p>"))).toBe(false);
  });

  it.each(components)("src/%s takes its texts from i18n", (path) => {
    expect(hardCodedLines(path)).toEqual([]);
  });
});
