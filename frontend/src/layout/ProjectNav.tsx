import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { Tooltip, type TooltipTriggerProps } from "../common/ui/Tooltip";
import { PROJECT_NAV, currentProjectNav, projectPageHref, type ProjectNavItem } from "../navigation/projectNav";
import { useActivityDrawer } from "./ActivityDrawerContext";

/** Props of {@link ProjectNav}. */
export interface ProjectNavProps {
  projectId: string;
  /** Icons only; each label moves to a tooltip (and stays the accessible name). */
  collapsed: boolean;
  /** Called after an entry is followed. */
  onNavigate?: () => void;
}

/** Class names of an entry and of its icon. */
export interface EntryClasses {
  entry: string;
  icon: string;
}

/** The classes of an entry in the sidebar. */
const LIST_CLASSES: EntryClasses = { entry: "project-nav__link", icon: "project-nav__icon" };

/** Props of {@link ProjectNavEntry}; the tooltip of a collapsed entry adds its trigger props. */
export interface ProjectNavEntryProps extends ProjectNavProps, TooltipTriggerProps {
  item: ProjectNavItem;
  current: boolean;
  /** Its class names; the list ones by default, the bottom bar has its own. */
  classes?: EntryClasses;
  /** Shows the entry's short label (the phone bottom bar); its full label stays the accessible name. */
  short?: boolean;
}

/**
 * One entry: a link to its page, or for Activity a button that opens the Activity drawer.
 * @param props - The entry, whether it is current, the project, the collapsed state, its classes, the short label flag
 *   and the tooltip trigger props.
 * @returns The link or the button.
 */
export function ProjectNavEntry(props: ProjectNavEntryProps): ReactNode {
  const { item, current, projectId, collapsed, onNavigate, classes = LIST_CLASSES, short = false, ...trigger } = props;
  const { t } = useTranslation();
  const { openActivity } = useActivityDrawer();
  const Icon = item.icon;
  const label = t(item.labelKey);
  const shown = short && item.shortLabelKey !== undefined ? t(item.shortLabelKey) : label;
  const shared = { ...trigger, className: classes.entry, "aria-label": collapsed || shown !== label ? label : undefined };
  const content = (
    <>
      <Icon aria-hidden="true" className={classes.icon} />
      {!collapsed && <span>{shown}</span>}
    </>
  );
  if (item.id === "activity") {
    const open = (): void => {
      onNavigate?.();
      openActivity();
    };
    return (
      <button type="button" {...shared} aria-haspopup="dialog" onClick={open}>
        {content}
      </button>
    );
  }
  return (
    <Link to={projectPageHref(projectId, item.id)} {...shared} aria-current={current ? "page" : undefined} onClick={onNavigate}>
      {content}
    </Link>
  );
}

/**
 * The entries of a project (Canvas, Data, Activity, Project settings), used by the sidebar. An entry is current on its own routes and their child routes: a block screen highlights Canvas.
 * @param props - Project id, collapsed state and an optional navigate handler.
 * @returns The list of entries.
 */
export function ProjectNav(props: ProjectNavProps): ReactNode {
  const { t } = useTranslation();
  const current = currentProjectNav(useLocation().pathname);
  return (
    <ul className="project-nav">
      {PROJECT_NAV.map((item) => {
        const entry = <ProjectNavEntry {...props} item={item} current={item.id === current} />;
        return (
          <li key={item.id}>
            {props.collapsed ? (
              <Tooltip label={t(item.labelKey)} placement="right">
                {entry}
              </Tooltip>
            ) : (
              entry
            )}
          </li>
        );
      })}
    </ul>
  );
}
