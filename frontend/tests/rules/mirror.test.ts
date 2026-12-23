// @vitest-environment node
import { describe, expect, it } from "vitest";
import { SRC_ROOT, TESTS_ROOT, listFiles } from "../helpers/files";

const sources = listFiles(SRC_ROOT).filter((path) => /\.tsx?$/.test(path) && !path.endsWith(".d.ts"));
const tests = new Set(listFiles(TESTS_ROOT));

/** The mirror test files of a source file: src/a/B.tsx -> tests/a/B.test.tsx; a .ts source may use a .tsx test. */
function mirrorsOf(path: string): string[] {
  const base = path.replace(/\.tsx?$/, ".test");
  return path.endsWith(".tsx") ? [`${base}.tsx`] : [`${base}.ts`, `${base}.tsx`];
}

describe("mirror rule", () => {
  it("finds source files", () => {
    expect(sources.length).toBeGreaterThan(10);
  });

  it.each(sources)("src/%s has its mirror test", (path) => {
    const mirrors = mirrorsOf(path);
    expect(mirrors.some((mirror) => tests.has(mirror)), `missing tests/${mirrors[0] ?? path}`).toBe(true);
  });
});
