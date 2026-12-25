import { useId, useLayoutEffect, useRef, useState, type ReactNode, type RefObject, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ChevronsUpDown, ScanEye, Search } from "lucide-react";
import { Tooltip } from "../components/Tooltip";
import { useToast } from "../components/ToastContext";
import { useProjectId } from "../navigation/useProjectId";
import { useProject } from "../projects/useProjects";
import { ActivityButton } from "./ActivityButton";
import { AppMenu } from "./AppMenu";

/** Props of {@link TopBar}. */
export interface TopBarProps {
  activeCount: number;
  onOpenActivity: () => void;
}

/**
 * Tells whether the text of an element is cut with an ellipsis; measured again when the text or the window size changes.
 * @param element - The element.
 * @param text - Its text.
 * @returns True when the text is wider than the element.
 */
function useIsCut(element: RefObject<HTMLElement | null>, text: string | undefined): boolean {
  const [cut, setCut] = useState(false);
  useLayoutEffect(() => {
    const measure = (): void => setCut(element.current !== null && element.current.scrollWidth > element.current.clientWidth);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [element, text]);
  return cut;
}

/** Props of {@link ProjectSwitcher}. */
interface ProjectSwitcherProps {
  /** The open project's id, or undefined outside a project. */
  projectId: string | undefined;
  /** Its name, once loaded; undefined while loading. */
  name: string | undefined;
  /** Whether loading the name failed (the id is shown instead). */
  failed: boolean;
}

/**
 * The project switcher (placeholder link to the projects): its name says which project is open ("Switch project
 * (current: Street cameras)"), a skeleton stands in for the name while it loads (the id only if loading fails), and a
 * name cut by the ellipsis shows in full in a tooltip.
 * @param props - The project id, its name and whether loading it failed.
 * @returns The link.
 */
function ProjectSwitcher({ projectId, name, failed }: ProjectSwitcherProps): ReactNode {
  const { t } = useTranslation();
  const label = useRef<HTMLSpanElement>(null);
  const shown = projectId === undefined ? t("topbar.allProjects") : (name ?? (failed ? projectId : undefined));
  const cut = useIsCut(label, shown);
  const link = (
    <Link to="/" className="topbar__project" aria-label={shown === undefined ? t("topbar.switchProject") : t("topbar.switchProjectCurrent", { name: shown })}>
      {shown === undefined ? (
        <span className="topbar__project-skeleton" aria-hidden="true" />
      ) : (
        <span ref={label} className="topbar__project-name">
          {shown}
        </span>
      )}
      <ChevronsUpDown aria-hidden="true" className="topbar__chevron" />
    </Link>
  );
  return cut && shown !== undefined ? (
    <Tooltip label={shown} placement="bottom-start">
      {link}
    </Tooltip>
  ) : (
    link
  );
}

/**
 * The top bar: brand, project switcher (placeholder, named after the open project), search, Activity with its badge
 * and the app menu.
 * @param props - The count of activities needing attention and the handler that opens the Activity drawer.
 * @returns The banner.
 */
export function TopBar({ activeCount, onOpenActivity }: TopBarProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const projectId = useProjectId();
  const project = useProject(projectId ?? "");
  const searchId = useId();
  const onSearch = (event: SyntheticEvent<HTMLFormElement>): void => {
    event.preventDefault();
    showToast(t("common.later"));
  };
  return (
    <header className="topbar">
      <Link to="/" className="topbar__brand">
        <ScanEye aria-hidden="true" className="topbar__logo" />
        <span className="topbar__name">{t("app.name")}</span>
      </Link>
      <ProjectSwitcher projectId={projectId} name={project.data?.name} failed={project.isError} />
      <form role="search" className="topbar__search" onSubmit={onSearch}>
        <label htmlFor={searchId} className="visually-hidden">
          {t("topbar.search")}
        </label>
        <Search aria-hidden="true" className="topbar__search-icon" />
        <input id={searchId} type="search" className="input topbar__search-input" placeholder={t("topbar.searchPlaceholder")} />
      </form>
      <div className="topbar__actions">
        <ActivityButton count={activeCount} onOpen={onOpenActivity} />
        <AppMenu />
      </div>
    </header>
  );
}
