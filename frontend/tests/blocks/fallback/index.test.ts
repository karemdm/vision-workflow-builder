import { describe, expect, it } from "vitest";
import fallbackBlockUi from "../../../src/blocks/fallback";

describe("fallback block UI", () => {
  it("has no work tab and lands on Parameters", () => {
    expect(fallbackBlockUi.tabs).toEqual([]);
    expect(fallbackBlockUi.runsColumns).toEqual([]);
    expect(fallbackBlockUi.defaultView).toBe("parameters");
  });
});
