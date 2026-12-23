// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FRONTEND_ROOT, SRC_ROOT, TESTS_ROOT, listFiles, readText } from "../helpers/files";

/** Code files of the frontend (sources, tests and styles), relative to frontend/. */
const files = [
  ...listFiles(SRC_ROOT).map((path) => `src/${path}`),
  ...listFiles(TESTS_ROOT).map((path) => `tests/${path}`),
].filter((path) => /\.(tsx?|css)$/.test(path));

describe("file sizes", () => {
  it.each(files)("%s has at most 400 lines", (path) => {
    expect(readText(FRONTEND_ROOT, path).split("\n").length).toBeLessThanOrEqual(400);
  });
});
