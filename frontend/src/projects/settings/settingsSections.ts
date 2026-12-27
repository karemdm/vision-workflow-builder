/** The sections of the page, in order; each id is also its in-page anchor (`#classes`). */
export const SETTINGS_SECTIONS = ["general", "classes", "models", "storage", "danger"] as const;

/** Id of one section. */
export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number];

/**
 * Tells whether a URL hash (such as "#classes") names a section.
 * @param hash - The location hash, with or without "#".
 * @returns The section id, or null.
 */
export function sectionOfHash(hash: string): SettingsSectionId | null {
  const id = hash.replace(/^#/, "");
  return SETTINGS_SECTIONS.find((section) => section === id) ?? null;
}
