import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { EMPTY_ACTIVITY } from "../activity/activity";
import { ActivitySections } from "../activity/ActivitySections";
import { PageHeader } from "./PageHeader";

/**
 * The full Activity page with the history of jobs.
 * @returns The screen.
 */
export function ActivityPage(): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="page">
      <PageHeader title={t("activity.title")} purpose={t("activity.pagePurpose")} />
      <ActivitySections counts={EMPTY_ACTIVITY} headingLevel={2} />
    </div>
  );
}
