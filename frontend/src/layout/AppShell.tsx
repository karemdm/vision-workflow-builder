import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { EMPTY_ACTIVITY, activeJobCount } from "../activity/activity";
import { ActivityDrawer } from "./ActivityDrawer";
import { ActivityDrawerContext } from "./ActivityDrawerContext";
import { TopBar } from "./TopBar";

/**
 * The frame of every screen: skip link, top bar, the routed content and the Activity drawer.
 * @returns The shell.
 */
export function AppShell(): ReactNode {
  const { t } = useTranslation();
  const [activityOpen, setActivityOpen] = useState(false);
  const counts = EMPTY_ACTIVITY;
  const drawer = useMemo(() => ({ openActivity: () => setActivityOpen(true) }), []);
  return (
    <ActivityDrawerContext.Provider value={drawer}>
      <div className="shell">
        <a href="#main" className="skip-link">
          {t("app.skipToContent")}
        </a>
        <TopBar activeJobs={activeJobCount(counts)} onOpenActivity={drawer.openActivity} />
        <div className="shell__body">
          <Outlet />
        </div>
        <ActivityDrawer open={activityOpen} onClose={() => setActivityOpen(false)} counts={counts} />
      </div>
    </ActivityDrawerContext.Provider>
  );
}
