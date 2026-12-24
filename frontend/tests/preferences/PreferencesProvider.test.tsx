import type { ReactNode } from "react";
import { act, fireEvent, screen } from "@testing-library/react";
import { useTranslation } from "react-i18next";
import { describe, expect, it } from "vitest";
import { PREFERENCES_STORAGE_KEY } from "../../src/preferences/preferences";
import { usePreferences } from "../../src/preferences/PreferencesContext";
import { memoryStorage, renderWithProviders } from "../helpers/render";

/** Shows the preferences and changes them. */
function Probe(): ReactNode {
  const { preferences, setPreference } = usePreferences();
  const { t } = useTranslation();
  return (
    <>
      <p data-testid="theme">{preferences.theme}</p>
      <p data-testid="text">{t("nav.data")}</p>
      <button type="button" onClick={() => setPreference("theme", "dark")}>
        dark
      </button>
      <button type="button" onClick={() => setPreference("language", "pt")}>
        pt
      </button>
    </>
  );
}

describe("PreferencesProvider", () => {
  it("applies, saves and switches language", () => {
    const storage = memoryStorage();
    renderWithProviders(<Probe />, { storage });
    expect(document.documentElement.dataset.theme).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "dark" }));
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(JSON.parse(storage.data[PREFERENCES_STORAGE_KEY] ?? "{}")).toMatchObject({ theme: "dark" });
    expect(screen.getByTestId("text")).toHaveTextContent("Data");
    fireEvent.click(screen.getByRole("button", { name: "pt" }));
    expect(screen.getByTestId("text")).toHaveTextContent("Dados");
    expect(document.documentElement.lang).toBe("pt-BR");
  });

  it("does not write on mount and follows another tab", () => {
    const storage = memoryStorage();
    renderWithProviders(<Probe />, { storage });
    expect(storage.data).toEqual({});
    storage.data[PREFERENCES_STORAGE_KEY] = JSON.stringify({ theme: "dark" });
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: PREFERENCES_STORAGE_KEY }));
    });
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(JSON.parse(storage.data[PREFERENCES_STORAGE_KEY] ?? "{}")).toEqual({ theme: "dark" });
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key: "other" }));
    });
    expect(screen.getByTestId("theme")).toHaveTextContent("dark");
  });
});
