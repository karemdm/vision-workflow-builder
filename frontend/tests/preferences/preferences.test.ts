import { describe, expect, it } from "vitest";
import {
  PREFERENCES_STORAGE_KEY,
  applyPreferences,
  defaultPreferences,
  isThemePreference,
  loadPreferences,
  savePreferences,
  type PreferenceStorage,
} from "../../src/preferences/preferences";
import { memoryStorage } from "../helpers/render";

const failing: PreferenceStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("blocked");
  },
};

describe("preferences", () => {
  it("defaults to the system theme and the browser language", () => {
    expect(defaultPreferences("pt-BR")).toEqual({
      theme: "system",
      contrast: "standard",
      language: "pt",
      sidebarCollapsed: null,
      paletteCollapsed: null,
    });
  });

  it.each([
    ["sidebarCollapsed", true, true],
    ["sidebarCollapsed", false, false],
    ["sidebarCollapsed", undefined, null],
    ["sidebarCollapsed", "yes", null],
    ["paletteCollapsed", true, true],
    ["paletteCollapsed", "yes", null],
  ] as const)("reads the stored %s choice %j as %j (unset until the person chooses)", (key, stored, expected) => {
    const storage = memoryStorage({ [PREFERENCES_STORAGE_KEY]: JSON.stringify({ theme: "dark", [key]: stored }) });
    expect(loadPreferences(storage, "en")[key]).toBe(expected);
  });

  it("knows the theme values", () => {
    expect(isThemePreference("dark")).toBe(true);
    expect(isThemePreference("blue")).toBe(false);
  });

  it("round-trips through storage", () => {
    const storage = memoryStorage();
    const preferences = { theme: "dark", contrast: "more", language: "pt", sidebarCollapsed: true, paletteCollapsed: false } as const;
    expect(savePreferences(storage, preferences)).toBe(true);
    expect(loadPreferences(storage, "en")).toEqual(preferences);
  });

  it("ignores invalid stored values", () => {
    const storage = memoryStorage({
      [PREFERENCES_STORAGE_KEY]: JSON.stringify({ theme: "neon", contrast: 1, language: "fr", sidebarCollapsed: "yes", paletteCollapsed: 1 }),
    });
    expect(loadPreferences(storage, "en")).toEqual(defaultPreferences("en"));
  });

  it("survives corrupt JSON, non-object JSON and a blocked storage", () => {
    expect(loadPreferences(memoryStorage({ [PREFERENCES_STORAGE_KEY]: "{" }), "en")).toEqual(defaultPreferences("en"));
    expect(loadPreferences(memoryStorage({ [PREFERENCES_STORAGE_KEY]: "3" }), "en")).toEqual(defaultPreferences("en"));
    expect(loadPreferences(failing, "en")).toEqual(defaultPreferences("en"));
    expect(savePreferences(failing, defaultPreferences("en"))).toBe(false);
  });

  it("applies theme, contrast and language to the root", () => {
    const root = document.createElement("html");
    applyPreferences(root, { theme: "dark", contrast: "more", language: "pt", sidebarCollapsed: false, paletteCollapsed: null });
    expect(root.dataset.theme).toBe("dark");
    expect(root.dataset.contrast).toBe("more");
    expect(root.lang).toBe("pt-BR");
    applyPreferences(root, defaultPreferences("en"));
    expect(root.dataset.theme).toBeUndefined();
    expect(root.dataset.contrast).toBeUndefined();
    expect(root.lang).toBe("en");
  });
});
