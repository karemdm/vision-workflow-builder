// @vitest-environment node
import { describe, expect, it } from "vitest";
import en from "../../src/i18n/locales/en.json";
import pt from "../../src/i18n/locales/pt.json";
import builtins from "../fixtures/builtin-blocks.json";
import pipelineBlocks from "../fixtures/pipeline-blocks.json";

/** A built-in block of the server catalog and the i18n keys of its name and one-line purpose. */
interface BuiltinBlock {
  ref: string;
  name_key: string;
  help_key: string;
}

/** A canvas block of the server catalogue and the i18n keys of its name, purpose and optional run label. */
interface PipelineBlock {
  type: string;
  i18n: { name: string; description: string; run_label?: string };
}

/**
 * Reads a dotted key from a locale file.
 * @param locale - The locale messages.
 * @param key - The dotted key, such as `workflowEditor.blocks.nms.name`.
 * @returns The message, or undefined when a part of the key is missing.
 */
function message(locale: unknown, key: string): unknown {
  return key.split(".").reduce<unknown>((node, part) => (typeof node === "object" && node !== null ? (node as Record<string, unknown>)[part] : undefined), locale);
}

// The fixture lists the built-in blocks of the server registry; a backend test fails when it falls out of date.
const blocks = (builtins as BuiltinBlock[]).flatMap((block) => [
  [block.ref, block.name_key],
  [block.ref, block.help_key],
]);

describe("built-in block strings", () => {
  it("knows the built-in blocks", () => {
    expect(builtins.map((block) => block.ref)).toContain("input@1");
  });

  it.each(blocks)("%s has %s in en and pt", (_ref, key) => {
    for (const locale of [en, pt]) {
      const text = message(locale, key);
      expect(typeof text === "string" && text.trim() !== "", key).toBe(true);
    }
  });
});

// The fixture is the server's canvas block catalogue; a backend test fails when it falls out of date.
const canvasBlocks = (pipelineBlocks as PipelineBlock[]).flatMap((block) =>
  Object.values(block.i18n).map((key) => [block.type, key]),
);

describe("canvas block strings", () => {
  it("knows the slice 1 blocks", () => {
    expect(pipelineBlocks.map((block) => block.type)).toEqual(["import_data", "predict"]);
  });

  it.each(canvasBlocks)("%s has %s in en and pt", (_type, key) => {
    for (const locale of [en, pt]) {
      const text = message(locale, key);
      expect(typeof text === "string" && text.trim() !== "", key).toBe(true);
    }
  });
});
