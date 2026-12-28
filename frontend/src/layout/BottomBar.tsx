import { useCallback, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { Ellipsis } from "lucide-react";
import { Dialog } from "../common/ui/Dialog";
import { PROJECT_NAV, currentProjectNav } from "../navigation/projectNav";
import { useCloseOnNavigate } from "../navigation/useCloseOnNavigate";
import { ProjectNav, ProjectNavEntry, type EntryClasses } from "./ProjectNav";

/** Props of {@link BottomBar}. */
export interface BottomBarProps {
  projectId: string;
}

/** The entries of the bar itself; "More" lists them all, Project settings included. */
const BAR_ITEMS = PROJECT_NAV.filter((item) => item.id !== "settings");

/** The classes of an entry of the bar. */
const BAR_CLASSES: EntryClasses = { entry: "bottombar__item", icon: "bottombar__icon" };

/**
 * The phone bottom bar (below 640 px): Canvas · Data · Activity · More, the entries of the sidebar. "More" opens every
 * entry in a sheet, rendered next to the nav (not inside it) so the nav can be hidden on larger screens.
 * @param props - The project id.
 * @returns The bottom navigation and its sheet.
 */
export function BottomBar({ projectId }: BottomBarProps): ReactNode {
  const { t } = useTranslation();
  const current = currentProjectNav(useLocation().pathname);
  const [moreOpen, setMoreOpen] = useState(false);
  const closeMore = useCallback(() => setMoreOpen(false), []);
  useCloseOnNavigate(closeMore);
  return (
    <>
      <nav aria-label={t("nav.bottom")} className="bottombar">
        {BAR_ITEMS.map((item) => (
          <ProjectNavEntry key={item.id} item={item} current={item.id === current} projectId={projectId} collapsed={false} classes={BAR_CLASSES} />
        ))}
        <button type="button" className="bottombar__item" aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>
          <Ellipsis aria-hidden="true" className="bottombar__icon" />
          <span>{t("nav.more")}</span>
        </button>
      </nav>
      <Dialog open={moreOpen} onClose={closeMore} title={t("nav.more")} variant="sheet">
        <ProjectNav projectId={projectId} collapsed={false} onNavigate={closeMore} />
      </Dialog>
    </>
  );
}
