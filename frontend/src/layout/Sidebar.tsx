import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { IconButton } from "../components/IconButton";
import { usePreferences } from "../preferences/PreferencesContext";
import { StageNav } from "./StageNav";

/** Props of {@link Sidebar}. */
export interface SidebarProps {
  projectId: string;
}

/**
 * The project sidebar by work stages; it collapses to icons and remembers the choice.
 * @param props - The project id.
 * @returns The sidebar navigation.
 */
export function Sidebar({ projectId }: SidebarProps): ReactNode {
  const { t } = useTranslation();
  const { preferences, setPreference } = usePreferences();
  const collapsed = preferences.sidebarCollapsed;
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
