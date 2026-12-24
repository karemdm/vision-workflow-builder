import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { attentionCount } from "../activity/activity";
import { useActivityCounts } from "../activity/useActivities";
import { useActivityEvents } from "../activity/useActivityEvents";
import { useCloseOnNavigate } from "../navigation/useCloseOnNavigate";
import { useFocusOnNavigate } from "../navigation/useFocusOnNavigate";
import { ActivityDrawer } from "./ActivityDrawer";
import { ActivityDrawerContext } from "./ActivityDrawerContext";
import { TopBar } from "./TopBar";

/**
 * The frame of every screen: skip link, top bar, the routed content and the Activity drawer. It follows
 * the server events so the activity badge and lists stay current.
 * @returns The shell.
 */
export function AppShell(): ReactNode {
  const { t } = useTranslation();
  const [activityOpen, setActivityOpen] = useState(false);
  const counts = useActivityCounts();
  useActivityEvents();
  const closeActivity = useCallback(() => setActivityOpen(false), []);
  useCloseOnNavigate(closeActivity);
  useFocusOnNavigate();
  const drawer = useMemo(() => ({ openActivity: () => setActivityOpen(true) }), []);
  return (
    <ActivityDrawerContext.Provider value={drawer}>
      <div className="shell">
        <a href="#main" className="skip-link">
          {t("app.skipToContent")}
        </a>
        <TopBar activeCount={attentionCount(counts)} onOpenActivity={drawer.openActivity} />
        <div className="shell__body">
          <Outlet />
        </div>
        <ActivityDrawer open={activityOpen} onClose={closeActivity} />
      </div>
    </ActivityDrawerContext.Provider>
  );
}
