/** The status of an activity as the shared state chip, with the activity state map beside its domain (12 §4). */
import type { ReactNode } from "react";
import { CircleAlert, CircleCheckBig, CircleStop, CircleX, Clock, LoaderCircle } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StatusChip, type StateLook } from "../common/status/StatusChip";
import type { ActivityStatus } from "./activityApi";

/** Word, token and icon of each activity status; an interrupted activity reads as one that needs a new run. */
export const ACTIVITY_STATE_LOOKS: Readonly<Record<ActivityStatus, StateLook>> = {
  waiting: { labelKey: "activity.status.waiting", token: "queued", icon: Clock },
  running: { labelKey: "activity.status.running", token: "running", icon: LoaderCircle, spinning: true },
  done: { labelKey: "activity.status.done", token: "done", icon: CircleCheckBig },
  failed: { labelKey: "activity.status.failed", token: "failed", icon: CircleX },
  cancelled: { labelKey: "activity.status.cancelled", token: "cancelled", icon: CircleStop },
  interrupted: { labelKey: "activity.status.interrupted", token: "stale", icon: CircleAlert },
};

/**
 * The status of an activity as a chip with its word and icon.
 * @param props - The status.
 * @returns The chip.
 */
export function ActivityStatusBadge({ status }: { status: ActivityStatus }): ReactNode {
  const { t } = useTranslation();
  const look = ACTIVITY_STATE_LOOKS[status];
  return <StatusChip token={look.token} icon={look.icon} label={t(look.labelKey)} spinning={look.spinning} />;
}
