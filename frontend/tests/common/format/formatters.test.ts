import { describe, expect, it } from "vitest";
import { formatBytes, formatDuration } from "../../../src/common/format/formatters";

describe("formatBytes", () => {
  it.each([
    [512, "512 byte"],
    [5 * 1024 * 1024, "5 MB"],
    [1.5 * 1024 ** 3, "1.5 GB"],
  ])("%d bytes reads %s", (bytes, text) => {
    expect(formatBytes(bytes, "en").replace(/\s/g, " ")).toBe(text);
  });
});

describe("formatDuration", () => {
  it.each([
    [125, "2:05"],
    [3725, "1:02:05"],
    [-4, "0:00"],
  ])("%d seconds reads %s", (seconds, text) => {
    expect(formatDuration(seconds)).toBe(text);
  });
});
