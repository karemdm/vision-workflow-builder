import { useEffect, useState } from "react";
import { SETTINGS_SECTIONS, sectionOfHash, type SettingsSectionId } from "./settingsSections";

/**
 * Follows the section the reader is on: the URL hash scrolls to its section, and scrolling updates the current one.
 * @param hash - The location hash.
 * @returns The id of the current section and a setter, for a click on the list (the last sections may not reach the top).
 */
export function useActiveSection(hash: string): [SettingsSectionId, (id: SettingsSectionId) => void] {
  const [active, setActive] = useState<SettingsSectionId>(sectionOfHash(hash) ?? "general");
  useEffect(() => {
    const target = sectionOfHash(hash);
    if (target !== null) {
      document.getElementById(target)?.scrollIntoView({ block: "start" });
    }
  }, [hash]);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((entry) => entry.isIntersecting);
        const first = SETTINGS_SECTIONS.find((id) => visible.some((entry) => entry.target.id === id));
        if (first !== undefined) {
          setActive(first);
        }
      },
      { rootMargin: "0px 0px -60% 0px" },
    );
    SETTINGS_SECTIONS.forEach((id) => {
      const element = document.getElementById(id);
      if (element !== null) {
        observer.observe(element);
      }
    });
    return () => observer.disconnect();
  }, []);
  return [active, setActive];
}
