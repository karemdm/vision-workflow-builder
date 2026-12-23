import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import { Tooltip } from "../components/Tooltip";
import { STAGES, stagePath } from "../navigation/stages";

/** Props of {@link StageNav}. */
export interface StageNavProps {
  projectId: string;
  /** Icons only; each label moves to a tooltip (and stays the accessible name). */
  collapsed: boolean;
  /** Called after a link is followed (the "More" sheet closes itself). */
  onNavigate?: () => void;
}

/**
 * The list of work stages of a project, used by the sidebar and by the phone "More" sheet.
 * @param props - Project id, collapsed state and an optional navigate handler.
 * @returns The list of stage links.
 */
export function StageNav({ projectId, collapsed, onNavigate }: StageNavProps): ReactNode {
  const { t } = useTranslation();
  return (
    <ul className="stage-nav">
      {STAGES.map((stage) => {
        const Icon = stage.icon;
        const label = t(`nav.${stage.id}`);
        const link = (
          <NavLink
            to={stagePath(projectId, stage)}
            end={stage.path === ""}
            className="stage-nav__link"
            aria-label={collapsed ? label : undefined}
            onClick={onNavigate}
          >
            <Icon aria-hidden="true" className="stage-nav__icon" />
            {!collapsed && <span>{label}</span>}
          </NavLink>
        );
        return (
          <li key={stage.id}>
            {collapsed ? (
              <Tooltip label={label} placement="right">
                {link}
              </Tooltip>
            ) : (
              link
            )}
          </li>
        );
      })}
    </ul>
  );
}
