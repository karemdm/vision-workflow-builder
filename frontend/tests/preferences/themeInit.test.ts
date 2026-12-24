import { describe, expect, it } from "vitest";
import html from "../../index.html?raw";
import script from "../../public/theme-init.js?raw";
import { PREFERENCES_STORAGE_KEY } from "../../src/preferences/preferences";

/** Runs the pre-paint script as the browser would. */
function runScript(): void {
  const element = document.createElement("script");
  element.textContent = script;
  document.head.append(element);
  element.remove();
}

describe("theme-init.js", () => {
  it("reads the preferences key and sets theme and contrast before React", () => {
    expect(script).toContain(PREFERENCES_STORAGE_KEY);
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ theme: "dark", contrast: "more" }));
    runScript();
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.contrast).toBe("more");
  });

  it("leaves the system theme alone for missing, system or corrupt values", () => {
    runScript();
    localStorage.setItem(PREFERENCES_STORAGE_KEY, "{not json");
    runScript();
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify({ theme: "system" }));
    runScript();
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });

  it("is loaded by index.html before the app", () => {
    expect(html.indexOf("/theme-init.js")).toBeGreaterThan(-1);
    expect(html.indexOf("/theme-init.js")).toBeLessThan(html.indexOf("/src/main.tsx"));
  });
});
