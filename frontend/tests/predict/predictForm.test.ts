import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import { hasOutputBlock, miniPath } from "../../src/predict/predictForm";
import { PREDICT_CATALOG, WITH_OUTPUT, WITHOUT_OUTPUT } from "../helpers/predict";

/** A translation function that gives the default value or the key. */
const t = ((key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key) as unknown as TFunction;

describe("predictForm", () => {
  it("finds the Output block and names the blocks in run order", () => {
    expect(hasOutputBlock(WITH_OUTPUT)).toBe(true);
    expect(hasOutputBlock(WITHOUT_OUTPUT)).toBe(false);
    expect(miniPath(WITH_OUTPUT, PREDICT_CATALOG, t)).toEqual(["input", "Keep best", "output"]);
  });
});
