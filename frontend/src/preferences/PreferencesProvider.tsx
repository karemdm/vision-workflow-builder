import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  PREFERENCES_STORAGE_KEY,
  applyPreferences,
  loadPreferences,
  savePreferences,
  type PreferenceStorage,
  type Preferences,
} from "./preferences";
import { PreferencesContext, type PreferencesContextValue } from "./PreferencesContext";

/** Props of {@link PreferencesProvider}. */
export interface PreferencesProviderProps {
  initialPreferences: Preferences;
  storage: PreferenceStorage;
  children: ReactNode;
}

/**
 * Holds the preferences, saves each change (never on mount), follows changes made in other tabs and applies theme, contrast and language to the document.
 * @param props - Initial preferences, the storage and the children.
 * @returns The provider element.
 */
export function PreferencesProvider({ initialPreferences, storage, children }: PreferencesProviderProps): ReactNode {
  const [preferences, setPreferences] = useState<Preferences>(initialPreferences);
  const { i18n } = useTranslation();

  const latest = useRef(initialPreferences);

  useEffect(() => {
    applyPreferences(document.documentElement, preferences);
    if (i18n.language !== preferences.language) {
      void i18n.changeLanguage(preferences.language);
    }
  }, [preferences, storage, i18n]);

  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key === null || event.key === PREFERENCES_STORAGE_KEY) {
        latest.current = loadPreferences(storage, navigator.language);
        setPreferences(latest.current);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [storage]);

  const setPreference = useCallback<PreferencesContextValue["setPreference"]>(
    (key, value) => {
      latest.current = { ...latest.current, [key]: value };
      setPreferences(latest.current);
      savePreferences(storage, latest.current);
    },
    [storage],
  );

  const value = useMemo(() => ({ preferences, setPreference }), [preferences, setPreference]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
