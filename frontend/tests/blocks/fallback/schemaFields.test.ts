import { describe, expect, it } from "vitest";
import { boundsText, numberProblem, readField, readFields, type SchemaField } from "../../../src/blocks/fallback/schemaFields";
import type { PipelineBlockType } from "../../../src/pipeline/pipelineApi";
import { PIPELINE_BLOCKS } from "../../helpers/pipeline";

const ROOT = { $defs: { Mode: { enum: ["a", "b"], type: "string", title: "Mode" } } };

describe("readFields", () => {
  it("reads the kinds of the catalogue's import block in declaration order", () => {
    const fields = readFields((PIPELINE_BLOCKS.find((block) => block.type === "import_data") as PipelineBlockType).params_schema);
    const byName = Object.fromEntries(fields.map((field) => [field.name, field]));
    expect(fields[0]?.name).toBe("source_path");
    expect(byName.source_path).toMatchObject({ kind: "string", nullable: true });
    expect(byName.job_size).toMatchObject({ kind: "integer" });
    expect(byName.adopted).toMatchObject({ kind: "boolean" });
    expect(byName.target?.kind).toBe("unsupported");
  });

  it("returns nothing for a schema without properties", () => {
    expect(readFields({})).toEqual([]);
    expect(readFields({ properties: { a: 3 } })).toEqual([]);
  });

  it("follows a $ref to an enum and keeps the bounds and the default of a number", () => {
    expect(readField("mode", { $ref: "#/$defs/Mode", default: "a" }, ROOT)).toMatchObject({ kind: "enum", options: ["a", "b"], default: "a" });
    expect(readField("x", { $ref: "#/missing" }, ROOT).kind).toBe("unsupported");
    const number = readField("x", { type: "number", minimum: 0, exclusiveMaximum: 1, maxLength: 4, title: "X" }, ROOT);
    expect(number).toMatchObject({ kind: "number", minimum: 0, exclusiveMaximum: 1, title: "X" });
  });
});

describe("numberProblem and boundsText", () => {
  const field = (extra: Partial<SchemaField>): SchemaField => ({ name: "n", title: "N", kind: "number", nullable: false, default: undefined, options: [], ...extra });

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
