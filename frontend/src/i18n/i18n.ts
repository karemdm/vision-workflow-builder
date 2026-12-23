import i18next, { type i18n as I18n } from "i18next";
import ICU from "i18next-icu";
import { initReactI18next } from "react-i18next";
import en from "./locales/en.json";
import pt from "./locales/pt.json";

/** Languages of the interface. Technical terms (recall, embedding, mAP, IoU, network names) stay in English. */
export const SUPPORTED_LANGUAGES = ["en", "pt"] as const;

/** One supported interface language. */
export type Language = (typeof SUPPORTED_LANGUAGES)[number];

/** Translation resources, one namespace per language. */
export const RESOURCES = { en: { translation: en }, pt: { translation: pt } } as const;

/**
 * Tells whether a value is a supported language code.
 * @param value - Any value, such as one read from storage.
 * @returns True for "en" or "pt".
 */
export function isLanguage(value: unknown): value is Language {
  return SUPPORTED_LANGUAGES.some((language) => language === value);
}

/**
 * Picks the interface language from a browser language tag.
 * @param navigatorLanguage - A BCP 47 tag such as "pt-BR" or "en-US".
 * @returns "pt" for any Portuguese tag, otherwise "en".
 */
export function detectLanguage(navigatorLanguage: string): Language {
  return navigatorLanguage.toLowerCase().startsWith("pt") ? "pt" : "en";
}

/** Options of {@link createI18n}. */
export interface CreateI18nOptions {
  /** Called with each key that has no translation (tests use it to fail on missing keys). */
  onMissingKey?: (key: string) => void;
}

/**
 * Creates an isolated, synchronously initialised i18next instance with ICU message format.
 * @param language - The starting language.
 * @param options - Optional missing-key callback.
 * @returns The ready instance.
 */
export function createI18n(language: Language, options: CreateI18nOptions = {}): I18n {
  const instance = i18next.createInstance();
  const { onMissingKey } = options;
  void instance
    .use(ICU)
    .use(initReactI18next)
    .init({
      resources: RESOURCES,
      lng: language,
      fallbackLng: "en",
      supportedLngs: [...SUPPORTED_LANGUAGES],
      initAsync: false,
      interpolation: { escapeValue: false },
      returnNull: false,
      saveMissing: onMissingKey !== undefined,
      missingKeyHandler: (_languages, _namespace, key) => onMissingKey?.(key),
    });
  return instance;
}
