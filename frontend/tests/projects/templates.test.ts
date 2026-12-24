import { describe, expect, it } from "vitest";
import { DEFAULT_TEMPLATE, TEMPLATE_BLOCKS, TEMPLATE_IDS, isTemplateId } from "../../src/projects/templates";

describe("templates", () => {
  it("offers eight templates, each with blocks for its diagram", () => {
    expect(TEMPLATE_IDS).toHaveLength(8);
    for (const id of TEMPLATE_IDS) {
      expect(TEMPLATE_BLOCKS[id].length).toBeGreaterThan(0);
    }
  });

  it("recommends detecting objects", () => {
    expect(DEFAULT_TEMPLATE).toBe("detect");
  });

  it("tells template ids from other values", () => {
    expect(isTemplateId("cascade")).toBe(true);
    expect(isTemplateId("cascading")).toBe(false);
    expect(isTemplateId(null)).toBe(false);
  });
});
