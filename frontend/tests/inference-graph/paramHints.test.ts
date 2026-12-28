import { describe, expect, it } from "vitest";
import { createI18n } from "../../src/i18n/i18n";
import { readParams } from "../../src/graph/inspector/paramSchema";
import { BLOCK_HINTS, blockHints, optionKey, paramHint, paramKey } from "../../src/inference-graph/paramHints";
import { BUILTINS } from "../helpers/inspector";

const i18n = createI18n("en");

describe("paramHints", () => {
  it("has hints for exactly the built-in blocks of the server", () => {
    expect(Object.keys(BLOCK_HINTS).sort()).toEqual(BUILTINS.map((block) => block.ref).sort());
  });

  it.each(BUILTINS.map((block) => [block.ref, block] as const))("%s: hints name only real params, and the order lists every one", (ref, block) => {
    const names = readParams(block.params_schema).map((param) => param.name);
    const hints = blockHints(ref);
    expect(Object.keys(hints?.params ?? {}).every((name) => names.includes(name))).toBe(true);
    const paired = (hints?.pairs ?? []).flatMap((pair) => [pair.min, pair.max]);
    const ordered = [...(hints?.order ?? []).filter((name) => !(hints?.pairs ?? []).some((pair) => pair.group === name)), ...paired];
    expect(ordered.sort()).toEqual([...names].sort());
  });

  it.each(BUILTINS.map((block) => [block.ref, block] as const))("%s: every field and option has an English label", (ref, block) => {
    const hints = blockHints(ref);
    const paired = new Set((hints?.pairs ?? []).flatMap((pair) => [pair.min, pair.max]));
    for (const param of readParams(block.params_schema)) {
      if (!paired.has(param.name)) {
        expect(i18n.exists(paramKey(block.type, param.name, "label")), param.name).toBe(true);
      }
      for (const option of param.options) {
        expect(i18n.exists(optionKey(block.type, param.name, option)), option).toBe(true);
      }
    }
    for (const pair of hints?.pairs ?? []) {
      expect(i18n.exists(paramKey(block.type, pair.group, "label"))).toBe(true);
    }
  });

  it("gives no hint for an unknown block or parameter", () => {
    expect(blockHints("ocr@1")).toBeUndefined();
    expect(paramHint("ocr@1", "lang")).toEqual({});
    expect(paramHint("nms@1", "nope")).toEqual({});
    expect(paramHint("slice@1", "tile_size")).toEqual({ unit: "px", step: 32 });
  });

  it("builds the label, help and option keys", () => {
    expect(paramKey("crop", "pad_ratio", "help")).toBe("workflowEditor.params.crop.pad_ratio.help");
    expect(optionKey("class_filter", "mode", "keep")).toBe("workflowEditor.params.class_filter.mode.options.keep");
  });
});
