import { useCallback, useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { CircleHelp, HeartPulse, Menu, Settings } from "lucide-react";
import { IconButton } from "../components/IconButton";
import { useToast } from "../components/ToastContext";
import { SUPPORTED_LANGUAGES, isLanguage } from "../i18n/i18n";
import { THEME_PREFERENCES } from "../preferences/preferences";
import { usePreferences } from "../preferences/PreferencesContext";

/**
 * Closes a popover when a pointer goes down outside it.
 * @param open - Whether the popover is open.
 * @param container - The element holding trigger and popover.
 * @param close - Closes the popover.
 * @returns Nothing.
 */
function useOutsideClose(open: boolean, container: RefObject<HTMLElement | null>, close: () => void): void {
  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (event.target instanceof Node && container.current?.contains(event.target) !== true) {
        close();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open, container, close]);
}

/**
 * The preference controls of the app menu: theme, high contrast and language.
 * @returns The controls.
 */
function PreferenceControls(): ReactNode {
  const { t } = useTranslation();
  const { preferences, setPreference } = usePreferences();
  const languageId = useId();
  const themeName = useId();
  return (
    <>
      <fieldset className="menu__group">
        <legend className="menu__legend">{t("menu.theme")}</legend>
        {THEME_PREFERENCES.map((theme) => (
          <label key={theme} className="menu__option">
            <input
              type="radio"
              name={themeName}
              value={theme}
              checked={preferences.theme === theme}
              onChange={() => setPreference("theme", theme)}
            />
            {t(`menu.themes.${theme}`)}
          </label>
        ))}
      </fieldset>
      <label className="menu__option">
        <input
          type="checkbox"
          checked={preferences.contrast === "more"}
          onChange={(event) => setPreference("contrast", event.target.checked ? "more" : "standard")}
        />
        {t("menu.highContrast")}
      </label>
      <div className="menu__field">
        <label htmlFor={languageId} className="menu__legend">
          {t("menu.language")}
        </label>
        <select
          id={languageId}
          className="select"
          value={preferences.language}
          onChange={(event) => {
            if (isLanguage(event.target.value)) {
              setPreference("language", event.target.value);
            }
          }}
        >
          {SUPPORTED_LANGUAGES.map((language) => (
            <option key={language} value={language}>
              {t(`languages.${language}`)}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

/**
 * The app menu: theme, contrast, language, help, App settings, System health and the open-source credit. Esc closes it and focus
 * returns to the menu button; it also closes when focus moves to another element outside it.
 * @returns The menu button and its popover.
 */
export function AppMenu(): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const container = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useOutsideClose(open, container, close);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape" && open) {
      event.stopPropagation();
      setOpen(false);
      container.current?.querySelector<HTMLButtonElement>(".app-menu__trigger")?.focus();
    }
  };
  const onBlur = (event: FocusEvent<HTMLDivElement>): void => {
    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
      setOpen(false);
    }
  };
  return (
    <div className="app-menu" ref={container} onKeyDown={onKeyDown} onBlur={onBlur} role="presentation">
      <IconButton
        label={t("menu.open")}
        icon={Menu}
        className="app-menu__trigger"
        tooltipPlacement="bottom-end"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      />
      <div id={panelId} className="menu" hidden={!open}>
        <PreferenceControls />
        <ul className="menu__links">
          <li>
            <button type="button" className="menu__link" onClick={() => showToast(t("common.later"))}>
              <CircleHelp aria-hidden="true" className="menu__icon" />
              {t("menu.help")}
            </button>
          </li>
          <li>
            <Link className="menu__link" to="/settings" onClick={close}>
              <Settings aria-hidden="true" className="menu__icon" />
              {t("menu.appSettings")}
            </Link>
          </li>
          <li>
            <Link className="menu__link" to="/settings/health" onClick={close}>
              <HeartPulse aria-hidden="true" className="menu__icon" />
              {t("menu.systemHealth")}
            </Link>
          </li>
        </ul>
        <p className="menu__credits">{t("menu.credits")}</p>
      </div>
    </div>
  );
}
