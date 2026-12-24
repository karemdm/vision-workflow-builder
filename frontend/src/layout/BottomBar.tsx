import { useCallback, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import { Activity, Database, Ellipsis, LayoutDashboard } from "lucide-react";
import { Dialog } from "../components/Dialog";
import { useCloseOnNavigate } from "../navigation/useCloseOnNavigate";
import { getStage, stagePath } from "../navigation/stages";
import { useActivityDrawer } from "./ActivityDrawerContext";
import { StageNav } from "./StageNav";

/** Props of {@link BottomBar}. */
export interface BottomBarProps {
  projectId: string;
}

/**
 * The phone bottom bar (below 640 px): Overview · Data · Activity · More. "More" opens every stage in a sheet,
 * rendered next to the nav (not inside it) so the nav can be hidden on larger screens.
 * @param props - The project id.
 * @returns The bottom navigation and its sheet.
 */
export function BottomBar({ projectId }: BottomBarProps): ReactNode {
  const { t } = useTranslation();
  const { openActivity } = useActivityDrawer();
  const [moreOpen, setMoreOpen] = useState(false);
  const closeMore = useCallback(() => setMoreOpen(false), []);
  useCloseOnNavigate(closeMore);
  return (
    <>
      <nav aria-label={t("nav.bottom")} className="bottombar">
        <NavLink to={stagePath(projectId, getStage("overview"))} end className="bottombar__item">
          <LayoutDashboard aria-hidden="true" className="bottombar__icon" />
          <span>{t("nav.overview")}</span>
        </NavLink>
        <NavLink to={stagePath(projectId, getStage("data"))} className="bottombar__item">
          <Database aria-hidden="true" className="bottombar__icon" />
          <span>{t("nav.data")}</span>
        </NavLink>
        <button type="button" className="bottombar__item" onClick={openActivity}>
          <Activity aria-hidden="true" className="bottombar__icon" />
          <span>{t("activity.title")}</span>
        </button>
        <button type="button" className="bottombar__item" aria-haspopup="dialog" onClick={() => setMoreOpen(true)}>
          <Ellipsis aria-hidden="true" className="bottombar__icon" />
          <span>{t("nav.more")}</span>
        </button>
      </nav>
      <Dialog open={moreOpen} onClose={closeMore} title={t("nav.more")} variant="sheet">
        <StageNav projectId={projectId} collapsed={false} onNavigate={closeMore} />
      </Dialog>
    </>
  );
}
