import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { ActivityStatus } from "../activity/activityApi";
import { STATUS_TONES } from "../activity/ActivityItem";
import { Badge } from "../components/Badge";

/**
 * The status of an activity as a badge with its word and icon, using the tones of the Activity screen.
 * @param props - The status.
 * @returns The badge.
 */
export function ActivityStatusBadge({ status }: { status: ActivityStatus }): ReactNode {
  const { t } = useTranslation();
  return <Badge tone={STATUS_TONES[status]}>{t(`activity.status.${status}`)}</Badge>;
}
