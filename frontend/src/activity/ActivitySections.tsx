import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { EmptyState } from "../components/EmptyState";
import { ACTIVITY_SECTIONS, type ActivityCounts } from "./activity";

/** Props of {@link ActivitySections}. */
export interface ActivitySectionsProps {
  counts: ActivityCounts;
  /** Heading level of the section titles, so the outline stays correct in the drawer and on the page. */
  headingLevel: 2 | 3;
}

/**
 * The four sections of the queue (Running, Waiting, Done, Interrupted), each with its empty state.
 * @param props - Job counts and the heading level.
 * @returns The sections.
 */
export function ActivitySections({ counts, headingLevel }: ActivitySectionsProps): ReactNode {
  const { t } = useTranslation();
  const prefix = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="activity-sections">
      {ACTIVITY_SECTIONS.map((section) => (
        <section key={section.id} className="activity-section" aria-labelledby={`${prefix}-${section.id}`}>
          <Heading id={`${prefix}-${section.id}`} className="activity-section__title">
            {t(`activity.sections.${section.id}.title`)}{" "}
            <span className="activity-section__count">{t("activity.count", { count: counts[section.id] })}</span>
          </Heading>
          {counts[section.id] === 0 && (
            <EmptyState size="inline" icon={section.icon} message={t(`activity.sections.${section.id}.empty`)} />
          )}
        </section>
      ))}
    </div>
  );
}
