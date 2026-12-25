import { useId, type ReactNode, type SyntheticEvent } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { ChevronsUpDown, ScanEye, Search } from "lucide-react";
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
 * The top bar: brand, project switcher (placeholder, named after the open project; the id until its name loads),
 * search, Activity with its badge and the app menu.
 * @param props - The count of activities needing attention and the handler that opens the Activity drawer.
 * @returns The banner.
 */
export function TopBar({ activeCount, onOpenActivity }: TopBarProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const projectId = useProjectId();
  const projectName = useProject(projectId ?? "").data?.name;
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
      <Link to="/" className="topbar__project" aria-label={t("topbar.switchProject")}>
        <span className="topbar__project-name">
          {projectId === undefined ? t("topbar.allProjects") : (projectName ?? projectId)}
        </span>
        <ChevronsUpDown aria-hidden="true" className="topbar__chevron" />
      </Link>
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
