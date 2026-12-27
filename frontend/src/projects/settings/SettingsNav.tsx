import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "./settingsSections";

/** Props of {@link SettingsNav}. */
export interface SettingsNavProps {
  current: SettingsSectionId;
  /** Called with the section a link goes to. */
  onChoose: (id: SettingsSectionId) => void;
}

/**
 * The list of sections: a side list on desktop, a row of tabs on a tablet and a list on a phone (by CSS). Each link
 * sets the URL hash, which scrolls to the section.
 * @param props - The current section and the choose handler.
 * @returns The navigation.
 */
export function SettingsNav({ current, onChoose }: SettingsNavProps): ReactNode {
  const { t } = useTranslation();
  return (
    <nav aria-label={t("common.sections")} className="settings-nav">
      <ul className="settings-nav__list">
        {SETTINGS_SECTIONS.map((id) => (
          <li key={id}>
            <Link
              to={{ hash: `#${id}` }}
              replace
              onClick={() => onChoose(id)}
              className={id === current ? "settings-nav__link settings-nav__link--current" : "settings-nav__link"}
              aria-current={id === current ? "location" : undefined}
            >
              {t(`settings.sections.${id}`)}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
