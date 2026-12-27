import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Outlet } from "react-router";
import { attentionCount } from "../activity/activity";
import { useActivityCounts } from "../activity/useActivities";
import { ACTIVITY_EVENT_TYPES } from "../activity/activityEventBus";
import { useActivityEvents } from "../activity/useActivityEvents";
import { useLiveStream } from "../common/live/useLiveStream";
import { useCloseOnNavigate } from "../navigation/useCloseOnNavigate";
import { useFocusOnNavigate } from "../navigation/useFocusOnNavigate";
import { PIPELINE_EVENT_TYPES } from "../pipeline/usePipelineEvents";
import { ActivityDrawer } from "./ActivityDrawer";
import { ActivityDrawerContext } from "./ActivityDrawerContext";
import { TopBar } from "./TopBar";

/** Every event type the app reads from the one server stream. */
const STREAM_EVENT_TYPES: readonly string[] = [...ACTIVITY_EVENT_TYPES, ...PIPELINE_EVENT_TYPES];

/**
 * The frame of every screen: skip link, top bar, the routed content and the Activity drawer. It keeps the one server
 * event stream open for every screen and follows the activity events so the activity badge and lists stay current.
 * @returns The shell.
 */
export function AppShell(): ReactNode {
  const { t } = useTranslation();
  const [activityOpen, setActivityOpen] = useState(false);
  const counts = useActivityCounts();
  useLiveStream(STREAM_EVENT_TYPES);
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
