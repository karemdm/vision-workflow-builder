import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { applyPreferences, savePreferences, type PreferenceStorage, type Preferences } from "./preferences";
import { PreferencesContext, type PreferencesContextValue } from "./PreferencesContext";

/** Props of {@link PreferencesProvider}. */
export interface PreferencesProviderProps {
  initialPreferences: Preferences;
  storage: PreferenceStorage;
  children: ReactNode;
}

/**
 * Holds the preferences, saves every change and applies theme, contrast and language to the document.
 * @param props - Initial preferences, the storage and the children.
 * @returns The provider element.
 */
export function PreferencesProvider({ initialPreferences, storage, children }: PreferencesProviderProps): ReactNode {
  const [preferences, setPreferences] = useState<Preferences>(initialPreferences);
  const { i18n } = useTranslation();

  useEffect(() => {
    applyPreferences(document.documentElement, preferences);
    savePreferences(storage, preferences);
    if (i18n.language !== preferences.language) {
      void i18n.changeLanguage(preferences.language);
    }
  }, [preferences, storage, i18n]);

  const setPreference = useCallback<PreferencesContextValue["setPreference"]>((key, value) => {
    setPreferences((current) => ({ ...current, [key]: value }));
  }, []);

  const value = useMemo(() => ({ preferences, setPreference }), [preferences, setPreference]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
