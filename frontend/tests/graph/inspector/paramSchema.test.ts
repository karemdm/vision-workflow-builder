import { describe, expect, it } from "vitest";
import { readParam, readParams } from "../../../src/graph/inspector/paramSchema";
import { builtin } from "../../helpers/inspector";

describe("paramSchema", () => {
  it("reads every property in declaration order with its kind, bounds and default", () => {
    const params = readParams(builtin("detect").params_schema);
    expect(params.map((param) => [param.name, param.kind])).toEqual([
      ["model_id", "string"],
      ["score_threshold", "number"],
      ["iou_threshold", "number"],
      ["max_detections", "integer"],
      ["classes", "array"],
    ]);
    expect(params[0]).toMatchObject({ title: "Model Id", default: "", maxLength: 64, nullable: false, options: [] });
    expect(params[3]).toMatchObject({ minimum: 1, maximum: 10000, default: 300 });
  });

  it("follows a $ref to an enum and keeps the referring node's default", () => {
    const measure = readParams(builtin("score_size_filter").params_schema).find((param) => param.name === "measure_in");
    expect(measure).toMatchObject({ kind: "enum", options: ["box", "original"], default: "original" });
  });

  it("reads anyOf [number, null] as a nullable number with the number's bounds", () => {
    const max = readParams(builtin("score_size_filter").params_schema).find((param) => param.name === "max_width");
    expect(max).toMatchObject({ kind: "number", nullable: true, default: null, minimum: 0, title: "Max Width" });
  });

  it("reads exclusive bounds", () => {
    const overlap = readParams(builtin("slice").params_schema).find((param) => param.name === "overlap_ratio");
    const cut = readParams(builtin("stitch").params_schema).find((param) => param.name === "cut_overlap");
    expect(overlap).toMatchObject({ minimum: 0, exclusiveMaximum: 1, maximum: undefined });
    expect(cut).toMatchObject({ exclusiveMinimum: 0, maximum: 1 });
  });

  it("falls back to the name and an unknown kind, and reads nothing without properties", () => {
    expect(readParam("odd", { $ref: "#/$defs/Missing", default: 1 }, {})).toMatchObject({ title: "odd", kind: "unknown", default: 1 });
    expect(readParams({})).toEqual([]);
    expect(readParams(builtin("input").params_schema)).toEqual([]);
  });

  it("reads an enum with a value that is not a string as an unknown kind, and a nullable string with its max length", () => {
    expect(readParam("mode", { enum: ["a", 1] }, {})).toMatchObject({ kind: "unknown", options: [] });
    expect(readParam("path", { anyOf: [{ type: "string", maxLength: 4 }, { type: "null" }], title: "Path" }, {})).toMatchObject({
      kind: "string",
      nullable: true,
      maxLength: 4,
    });
  });
});
