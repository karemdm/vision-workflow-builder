/** Degrees between two neighbouring default hues (the golden angle keeps near classes apart). */
const HUE_STEP = 137.508;

/**
 * Turns an HSL colour into a "#rrggbb" string, the value a colour input holds.
 * @param hue - Hue in degrees.
 * @param saturation - 0 to 1.
 * @param lightness - 0 to 1.
 * @returns The hex colour.
 */
export function hslToHex(hue: number, saturation: number, lightness: number): string {
  const amount = saturation * Math.min(lightness, 1 - lightness);
  const channel = (offset: number): string => {
    const k = (offset + hue / 30) % 12;
    const value = lightness - amount * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}

/**
 * Gives the colour a class without one shows in the colour input, and a new class starts with.
 * @param index - Place of the class in the list.
 * @returns A hex colour that differs from its neighbours.
 */
export function defaultColour(index: number): string {
  return hslToHex((index * HUE_STEP) % 360, 0.65, 0.5);
}
