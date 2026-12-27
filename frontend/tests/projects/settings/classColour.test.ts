import { describe, expect, it } from "vitest";
import { defaultColour, hslToHex } from "../../../src/projects/settings/classColour";

describe("classColour", () => {
  it.each([
    [0, 1, 0.5, "#ff0000"],
    [120, 1, 0.5, "#00ff00"],
    [240, 1, 0.5, "#0000ff"],
    [0, 0, 1, "#ffffff"],
  ])("turns hsl(%i, %f, %f) into %s", (hue, saturation, lightness, hex) => {
    expect(hslToHex(hue, saturation, lightness)).toBe(hex);
  });

  it("gives neighbouring classes different colours in the hex form of a colour input", () => {
    expect(defaultColour(0)).toMatch(/^#[0-9a-f]{6}$/);
    expect(defaultColour(0)).not.toBe(defaultColour(1));
  });
});
