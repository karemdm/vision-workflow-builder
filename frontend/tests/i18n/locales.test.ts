import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { describe, expect, it } from "vitest";
import en from "../../src/i18n/locales/en.json";
import pt from "../../src/i18n/locales/pt.json";

type Tree = { [key: string]: string | Tree };

/** Flattens a nested translation tree into dotted keys. */
function flatten(tree: Tree, prefix = ""): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, value] of Object.entries(tree)) {
    const path = prefix === "" ? key : `${prefix}.${key}`;
    if (typeof value === "string") {
      out.set(path, value);
    } else {
      flatten(value, path).forEach((text, nested) => out.set(nested, text));
    }
  }
  return out;
}

/** Collects the argument names of an ICU message (plural branches included). */
function argumentsOf(elements: MessageFormatElement[], found = new Set<string>()): Set<string> {
  for (const element of elements) {
    if (element.type === TYPE.literal || element.type === TYPE.pound) {
      continue;
    }
    if (element.type === TYPE.tag) {
      argumentsOf(element.children, found);
      continue;
    }
    found.add(element.value);
    if (element.type === TYPE.plural || element.type === TYPE.select) {
      Object.values(element.options).forEach((option) => argumentsOf(option.value, found));
    }
  }
  return found;
}

const enKeys = flatten(en);
const ptKeys = flatten(pt);

describe("translations", () => {
  it("en and pt have the same keys", () => {
    expect([...ptKeys.keys()].sort()).toEqual([...enKeys.keys()].sort());
  });

  it.each([...enKeys.keys()])("%s has the same placeholders in both languages", (key) => {
    const english = argumentsOf(parse(enKeys.get(key) ?? ""));
    const portuguese = argumentsOf(parse(ptKeys.get(key) ?? ""));
    expect([...portuguese].sort()).toEqual([...english].sort());
  });

  it("no translation is empty", () => {
    const empty = [...enKeys, ...ptKeys].filter(([, text]) => text.trim() === "").map(([key]) => key);
    expect(empty).toEqual([]);
  });

  it("technical terms stay in English in Portuguese", () => {
    for (const term of ["recall", "precision", "mAP", "embedding", "SAM", "ONNX", "Backbone", "active learning"]) {
      const inEnglish = [...enKeys.values()].some((text) => text.includes(term));
      const inPortuguese = [...ptKeys.values()].some((text) => text.includes(term));
      expect(inPortuguese, term).toBe(inEnglish);
    }
  });
});
