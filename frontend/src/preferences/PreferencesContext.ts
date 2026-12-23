import { createContext, useContext } from "react";
import type { Preferences } from "./preferences";

/** What the preferences context offers to components. */
export interface PreferencesContextValue {
  preferences: Preferences;
  /** Changes one preference; it is saved and applied at once. */
  setPreference: <K extends keyof Preferences>(key: K, value: Preferences[K]) => void;
}

/** Context filled by PreferencesProvider. */
export const PreferencesContext = createContext<PreferencesContextValue | null>(null);

/**
 * Reads the preferences context.
 * @returns The current preferences and the setter.
 * @throws Error when used outside PreferencesProvider.
 */
export function usePreferences(): PreferencesContextValue {
  const value = useContext(PreferencesContext);
  if (value === null) {
    throw new Error("usePreferences must be used inside PreferencesProvider");
  }
  return value;
}
