import { detectLanguage, isLanguage, type Language } from "../i18n/i18n";

/** Colour theme chosen by the person; "system" follows the operating system. */
export type ThemePreference = "system" | "light" | "dark";

/** Contrast level; "more" turns on the high-contrast token set. */
export type ContrastPreference = "standard" | "more";

/** Everything the shell remembers between visits. */
export interface Preferences {
  theme: ThemePreference;
  contrast: ContrastPreference;
  language: Language;
  /** The person's choice; null until they toggle it, so the editor may collapse the sidebar on narrow screens. */
  sidebarCollapsed: boolean | null;
  /** The same for the canvas palette; null until they toggle it, so it starts as the rail below 1440 px (issue 322). */
  paletteCollapsed: boolean | null;
}

/** Key of the preferences in local storage. */
export const PREFERENCES_STORAGE_KEY = "vwb.preferences";

/** The theme choices, in the order the menu shows them. */
export const THEME_PREFERENCES: readonly ThemePreference[] = ["system", "light", "dark"];

/** Minimal storage interface, so tests can pass a fake or a failing one. */
export type PreferenceStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * Tells whether a value is a known theme preference.
 * @param value - Any value read from storage.
 * @returns True when the value is "system", "light" or "dark".
 */
export function isThemePreference(value: unknown): value is ThemePreference {
  return THEME_PREFERENCES.some((theme) => theme === value);
}

/**
 * Builds the default preferences for a first visit.
 * @param navigatorLanguage - The browser language, such as "pt-BR".
 * @returns Defaults: system theme, standard contrast, sidebar and palette choices unset, the detected language.
 */
export function defaultPreferences(navigatorLanguage: string): Preferences {
  return {
    theme: "system",
    contrast: "standard",
    language: detectLanguage(navigatorLanguage),
    sidebarCollapsed: null,
    paletteCollapsed: null,
  };
}

/**
 * Reads the stored JSON, tolerating a blocked or corrupt storage.
 * @param storage - Where preferences are kept.
 * @returns The parsed object, or an empty object when nothing usable is stored.
 */
function readStored(storage: PreferenceStorage): Record<string, unknown> {
  try {
    const raw = storage.getItem(PREFERENCES_STORAGE_KEY);
    const parsed: unknown = raw === null ? {} : JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Loads the preferences, keeping only valid stored values over the defaults.
 * @param storage - Where preferences are kept.
 * @param navigatorLanguage - The browser language, used when no language is stored.
 * @returns The preferences to start with.
 */
export function loadPreferences(storage: PreferenceStorage, navigatorLanguage: string): Preferences {
  const defaults = defaultPreferences(navigatorLanguage);
  const stored = readStored(storage);
  return {
    theme: isThemePreference(stored.theme) ? stored.theme : defaults.theme,
    contrast: stored.contrast === "more" ? "more" : defaults.contrast,
    language: isLanguage(stored.language) ? stored.language : defaults.language,
    sidebarCollapsed: typeof stored.sidebarCollapsed === "boolean" ? stored.sidebarCollapsed : defaults.sidebarCollapsed,
    paletteCollapsed: typeof stored.paletteCollapsed === "boolean" ? stored.paletteCollapsed : defaults.paletteCollapsed,
  };
}

/**
 * Saves the preferences; a blocked storage is ignored (the choice still applies to this visit).
 * @param storage - Where preferences are kept.
 * @param preferences - The preferences to save.
 * @returns True when the preferences were written.
 */
export function savePreferences(storage: PreferenceStorage, preferences: Preferences): boolean {
  try {
    storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

/**
 * Applies theme, contrast and language to the document root, where the tokens read them.
 * @param root - The <html> element.
 * @param preferences - The preferences to apply.
 * @returns Nothing.
 */
export function applyPreferences(root: HTMLElement, preferences: Preferences): void {
  if (preferences.theme === "system") {
    delete root.dataset.theme;
  } else {
    root.dataset.theme = preferences.theme;
  }
  if (preferences.contrast === "more") {
    root.dataset.contrast = "more";
  } else {
    delete root.dataset.contrast;
  }
  root.lang = preferences.language === "pt" ? "pt-BR" : "en";
}
