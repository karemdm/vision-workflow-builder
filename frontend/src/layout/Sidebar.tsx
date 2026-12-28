import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "../common/ui/IconButton";
import { usePreferences } from "../preferences/PreferencesContext";
import { useMediaQuery } from "../inference-graph/useMediaQuery";
import { StageNav } from "./StageNav";

/** Screens narrower than this collapse the sidebar on the workflow editor, until the person chooses (screen spec §2.1). */
export const EDITOR_COLLAPSE_QUERY = "(max-width: 1439px)";

/** The workflow editor route of a project (not Versions or Test on a sample). */
const EDITOR_PATH = /\/workflow\/?$/;

/** Props of {@link Sidebar}. */
export interface SidebarProps {
  projectId: string;
}

/**
 * The project sidebar by work stages; it collapses to icons and remembers the choice. Until the person chooses, it collapses by itself on the workflow editor below 1440 px.
 * @param props - The project id.
 * @returns The sidebar navigation.
 */
export function Sidebar({ projectId }: SidebarProps): ReactNode {
  const { t } = useTranslation();
  const { preferences, setPreference } = usePreferences();
  const narrow = useMediaQuery(EDITOR_COLLAPSE_QUERY);
  const onEditor = EDITOR_PATH.test(useLocation().pathname);
  const collapsed = preferences.sidebarCollapsed ?? (onEditor && narrow);
  return (
    <nav aria-label={t("nav.stages")} className={collapsed ? "sidebar sidebar--collapsed" : "sidebar"}>
      <StageNav projectId={projectId} collapsed={collapsed} />
      <div className="sidebar__footer">
        <IconButton
          label={collapsed ? t("nav.expand") : t("nav.collapse")}
          icon={collapsed ? PanelLeftOpen : PanelLeftClose}
          aria-expanded={!collapsed}
          tooltipPlacement="right"
          onClick={() => setPreference("sidebarCollapsed", !collapsed)}
        />
      </div>
    </nav>
  );
}
