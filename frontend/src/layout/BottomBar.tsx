import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { PROJECT_NAV, currentProjectNav } from "../navigation/projectNav";
import { ProjectNavEntry, type EntryClasses } from "./ProjectNav";

/** Props of {@link BottomBar}. */
export interface BottomBarProps {
  projectId: string;
}

/** The classes of an entry of the bar. */
const BAR_CLASSES: EntryClasses = { entry: "bottombar__item", icon: "bottombar__icon" };

/**
 * The phone bottom bar (below 640 px): Canvas, Data, Activity and Project settings, every entry of `PROJECT_NAV`, as
 * four 44 px targets. An entry with a short label shows it (pt "Configurações"), keeping its full name for screen readers.
 *
 * "More" returns only when a fifth entry arrives and no longer fits; it must never repeat an entry already on the bar.
 * @param props - The project id.
 * @returns The bottom navigation.
 */
export function BottomBar({ projectId }: BottomBarProps): ReactNode {
  const { t } = useTranslation();
  const current = currentProjectNav(useLocation().pathname);
  return (
    <nav aria-label={t("nav.bottom")} className="bottombar">
      {PROJECT_NAV.map((item) => (
        <ProjectNavEntry key={item.id} item={item} current={item.id === current} projectId={projectId} collapsed={false} classes={BAR_CLASSES} short />
      ))}
    </nav>
  );
}
