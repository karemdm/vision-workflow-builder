import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/Button";
import { EmptyState } from "../components/EmptyState";
import { ACTIVITY_SECTIONS, type ActivitySection } from "./activity";
import type { Activity } from "./activityApi";
import { ActivityItem, type ActivityReorder } from "./ActivityItem";
import { totalOf, useActivityAction, useActivitySection, type ActivityAction } from "./useActivities";

/** Props of {@link ActivitySections}. */
export interface ActivitySectionsProps {
  /** Heading level of the section titles, so the outline stays correct in the drawer and on the page. */
  headingLevel: 2 | 3;
}

/** Props of {@link ActivitySectionView}. */
interface ActivitySectionViewProps {
  section: ActivitySection;
  headingId: string;
  headingLevel: 2 | 3;
}

/** Props of {@link ActivityList}. */
interface ActivityListProps {
  items: readonly Activity[];
  reorderable: boolean;
  onAction: (action: ActivityAction) => void;
  busy: boolean;
}

/**
 * Builds the reorder handles of a waiting activity: its index among the loaded waiting activities of its queue.
 * @param items - Loaded waiting activities, in run order.
 * @param activity - The activity.
 * @param dragged - The activity being dragged, if any.
 * @param setDragged - Remembers the dragged activity.
 * @param onAction - Sends the move.
 * @returns The reorder handles.
 */
export function reorderOf(
  items: readonly Activity[],
  activity: Activity,
  dragged: Activity | null,
  setDragged: (activity: Activity | null) => void,
  onAction: (action: ActivityAction) => void,
): ActivityReorder {
  const queue = items.filter((item) => item.queue === activity.queue);
  const index = queue.indexOf(activity);
  return {
    index,
    count: queue.length,
    onDragStart: () => setDragged(activity),
    onDrop: () => {
      setDragged(null);
      if (dragged !== null && dragged.id !== activity.id && dragged.queue === activity.queue) {
        onAction({ type: "move", activity: dragged, position: index });
      }
    },
  };
}

/**
 * The activities of a section; waiting ones can be reordered.
 * @param props - Items, whether they can be reordered, the action handler and whether an action is pending.
 * @returns The list.
 */
function ActivityList({ items, reorderable, onAction, busy }: ActivityListProps): ReactNode {
  const [dragged, setDragged] = useState<Activity | null>(null);
  return (
    <ul className="activity-list">
      {items.map((activity) => (
        <ActivityItem
          key={activity.id}
          activity={activity}
          reorder={reorderable ? reorderOf(items, activity, dragged, setDragged, onAction) : undefined}
          onAction={onAction}
          busy={busy}
        />
      ))}
    </ul>
  );
}

/**
 * One section: its title and count, then its activities page by page, its empty state or its load error.
 * @param props - The section, the id and level of its heading.
 * @returns The section.
 */
function ActivitySectionView({ section, headingId, headingLevel }: ActivitySectionViewProps): ReactNode {
  const { t } = useTranslation();
  const query = useActivitySection(section.id);
  const action = useActivityAction();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const total = totalOf(query.data);
  return (
    <section className="activity-section" aria-labelledby={headingId}>
      <Heading id={headingId} className="activity-section__title">
        {t(`activity.sections.${section.id}.title`)}{" "}
        <span className="activity-section__count">{t("activity.count", { count: total })}</span>
      </Heading>
      {query.isError && (
        <div className="activity-section__error" role="alert">
          <p>{t("activity.loadError")}</p>
          <Button onClick={() => void query.refetch()}>{t("activity.retry")}</Button>
        </div>
      )}
      {query.isSuccess && total === 0 && (
        <EmptyState size="inline" icon={section.icon} message={t(`activity.sections.${section.id}.empty`)} />
      )}
      {items.length > 0 && (
        <ActivityList
          items={items}
          reorderable={section.id === "waiting"}
          onAction={(value) => action.mutate(value)}
          busy={action.isPending}
        />
      )}
      {query.hasNextPage && (
        <Button disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
          {t("activity.loadMore")}
        </Button>
      )}
    </section>
  );
}

/**
 * The four sections of the queue (Running, Waiting, Done, Interrupted), loaded from the server.
 * @param props - The heading level.
 * @returns The sections.
 */
export function ActivitySections({ headingLevel }: ActivitySectionsProps): ReactNode {
  const prefix = useId();
  return (
    <div className="activity-sections">
      {ACTIVITY_SECTIONS.map((section) => (
        <ActivitySectionView
          key={section.id}
          section={section}
          headingId={`${prefix}-${section.id}`}
          headingLevel={headingLevel}
        />
      ))}
    </div>
  );
}
