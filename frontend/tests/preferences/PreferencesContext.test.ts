import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { usePreferences } from "../../src/preferences/PreferencesContext";

describe("usePreferences", () => {
  it("fails outside the provider", () => {
    expect(() => renderHook(() => usePreferences())).toThrow("PreferencesProvider");
  });
});
