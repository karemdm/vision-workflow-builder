import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ActivitySections } from "../activity/ActivitySections";
import { PageHeader } from "./PageHeader";

/**
 * The full Activity page: every section, with the history of finished activities.
 * @returns The screen.
 */
export function ActivityPage(): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="page">
      <PageHeader title={t("activity.title")} purpose={t("activity.pagePurpose")} />
      <ActivitySections headingLevel={2} />
    </div>
  );
}
