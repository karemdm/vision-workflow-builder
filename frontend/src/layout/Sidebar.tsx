import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "../common/ui/IconButton";
import { usePreferences } from "../preferences/PreferencesContext";
import { useMediaQuery } from "../inference-graph/useMediaQuery";
import { ProjectNav } from "./ProjectNav";

/** Screens narrower than this collapse the sidebar on the item graph editor, until the person chooses (workflow-editor spec §2.1). */
export const EDITOR_COLLAPSE_QUERY = "(max-width: 1439px)";

/** The canvas of a project, where the sidebar starts collapsed at every width (project-canvas spec §4.1). */
const CANVAS_PATH = /^\/p\/[^/]+\/canvas\/?$/;

/** The Prediction steps tab of a block, the item graph editor (it was the `/workflow` page). */
const EDITOR_PATH = /^\/p\/[^/]+\/blocks\/[^/]+\/graph\/?$/;

/** Props of {@link Sidebar}. */
export interface SidebarProps {
  projectId: string;
}

/**
 * The project sidebar (Canvas, Data, Activity, Project settings); it collapses to icons and remembers the choice. Until
 * the person chooses, it collapses by itself on the canvas, and on the item graph editor below 1440 px.
 * @param props - The project id.
 * @returns The sidebar navigation.
 */
export function Sidebar({ projectId }: SidebarProps): ReactNode {
  const { t } = useTranslation();
  const { preferences, setPreference } = usePreferences();
  const narrow = useMediaQuery(EDITOR_COLLAPSE_QUERY);
  const { pathname } = useLocation();
  const collapsed = preferences.sidebarCollapsed ?? (CANVAS_PATH.test(pathname) || (EDITOR_PATH.test(pathname) && narrow));
  return (
    <nav aria-label={t("nav.sections")} className={collapsed ? "sidebar sidebar--collapsed" : "sidebar"}>
      <ProjectNav projectId={projectId} collapsed={collapsed} />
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
