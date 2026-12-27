import { describe, expect, it } from "vitest";
import { readParams, type ParamSchema } from "../../../src/graph/inspector/paramSchema";
import {
  boundMessage,
  boundsText,
  formatNumber,
  formatPercent,
  isChanged,
  numberProblem,
  paramValue,
  parseNumber,
  sameValue,
  stepNumber,
} from "../../../src/graph/inspector/paramValues";
import { builtin } from "../../helpers/inspector";

/** A parameter of a built-in block. */
function param(type: string, name: string): ParamSchema {
  const found = readParams(builtin(type).params_schema).find((candidate) => candidate.name === name);
  if (found === undefined) {
    throw new Error(name);
  }
  return found;
}

const plain = (bound: number): string => String(bound);

describe("paramValues", () => {
  it.each([
    ["0.25", false, { ok: true, value: 0.25 }],
    [" 0,25 ", false, { ok: true, value: 0.25 }],
    [",5", false, { ok: true, value: 0.5 }],
    ["-3", true, { ok: true, value: -3 }],
    ["", true, { ok: true, value: null }],
    ["abc", false, { ok: false, reason: "notNumber" }],
    ["1.2.3", false, { ok: false, reason: "notNumber" }],
    ["1,5", true, { ok: false, reason: "integer" }],
  ])("parses %j (integer %s)", (text, integer, expected) => {
    expect(parseNumber(text, integer)).toEqual(expected);
  });

  it("formats numbers and percents in the UI language, without grouping", () => {
    expect(formatNumber(0.25, "pt")).toBe("0,25");
    expect(formatNumber(10000, "en")).toBe("10000");
    expect(formatNumber(1 / 3, "en")).toBe("0.333");
    expect(formatPercent(0.25, "en")).toBe("25");
    expect(formatPercent(0.125, "pt")).toBe("12,5");
  });

  it("steps within the bounds and never reaches an exclusive bound", () => {
    const score = param("detect", "score_threshold");
    expect(stepNumber(0.25, 0.05, 1, score)).toBe(0.3);
    expect(stepNumber(0.98, 0.05, 1, score)).toBe(1);
    expect(stepNumber(0.02, 0.05, -10, score)).toBe(0);
    expect(stepNumber(0.9, 0.05, 10, param("slice", "overlap_ratio"))).toBe(0.9);
    expect(stepNumber(0.05, 0.05, -1, param("stitch", "cut_overlap"))).toBe(0.05);
  });

  it.each([
    ["detect", "score_threshold", 1.5, { key: "range", values: { min: "0", max: "1" } }],
    ["slice", "tile_size", 0, { key: "minOnly", values: { min: "1" } }],
    ["slice", "overlap_ratio", 1, { key: "exclusiveMax", values: { min: "0", max: "1" } }],
    ["stitch", "cut_overlap", 0, { key: "exclusiveMin", values: { min: "0", max: "1" } }],
    ["detect", "model_id", "x".repeat(65), { key: "maxLength", values: { max: 64 } }],
    ["detect", "score_threshold", 0.5, undefined],
    ["score_size_filter", "max_width", null, undefined],
  ])("checks %s.%s = %j", (type, name, value, expected) => {
    expect(boundMessage(value, param(type, name), plain)).toEqual(expected);
  });

  it("compares lists by content and tells a stored value from the default", () => {
    expect(sameValue(["a"], ["a"])).toBe(true);
    expect(sameValue(["a"], ["b"])).toBe(false);
    const score = param("detect", "score_threshold");
    expect(paramValue({}, score)).toBe(0.25);
    expect(paramValue({ score_threshold: 0.5 }, score)).toBe(0.5);
    expect(isChanged({ score_threshold: 0.5 }, score)).toBe(true);
    expect(isChanged({ score_threshold: 0.25 }, score)).toBe(false);
    expect(isChanged({}, score)).toBe(false);
  });
});

describe("numberProblem and boundsText", () => {
  const field = (extra: Partial<ParamSchema>): ParamSchema => ({ name: "n", title: "N", kind: "number", nullable: false, default: undefined, options: [], ...extra });

  it.each([
    [{ kind: "integer" as const }, 1.5, "integer"],
    [{ minimum: 1 }, 0, "range"],
    [{ maximum: 1 }, 2, "range"],
    [{ exclusiveMinimum: 0 }, 0, "range"],
    [{ exclusiveMaximum: 1 }, 1, "range"],
    [{ minimum: 0, maximum: 1 }, 1, null],
  ])("checks %j against %d", (extra, value, expected) => {
    expect(numberProblem(field(extra), value)).toBe(expected);
  });

  it("writes the bounds with signs", () => {
    expect(boundsText(field({ minimum: 0, exclusiveMaximum: 1 }))).toBe("≥ 0, < 1");
    expect(boundsText(field({}))).toBe("");
  });
});
