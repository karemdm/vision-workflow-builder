import type { DragEvent, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, RotateCcw, Trash2, X } from "lucide-react";
import { Badge, type BadgeTone } from "../components/Badge";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import type { Activity, ActivityStatus } from "./activityApi";
import type { ActivityAction } from "./useActivities";

/** Badge tone of each status; the badge text says the status, so colour is never the only cue. */
export const STATUS_TONES: Readonly<Record<ActivityStatus, BadgeTone>> = {
  waiting: "neutral",
  running: "info",
  done: "success",
  failed: "danger",
  cancelled: "neutral",
  interrupted: "warning",
};

/** Place of a waiting activity among the waiting activities of its queue, for reordering. */
export interface ActivityReorder {
  /** Zero-based index in its queue. */
  index: number;
  /** Waiting activities loaded in its queue. */
  count: number;
  onDragStart: () => void;
  onDrop: () => void;
}

/** Props of {@link ActivityItem}. */
export interface ActivityItemProps {
  activity: Activity;
  /** Set for waiting activities: move buttons and drag and drop. */
  reorder?: ActivityReorder;
  onAction: (action: ActivityAction) => void;
  /** An action is being sent: the buttons wait. */
  busy: boolean;
}

/**
 * Lets a drop happen on the item (the browser refuses drops by default).
 * @param event - The drag-over event.
 */
function allowDrop(event: DragEvent<HTMLLIElement>): void {
  event.preventDefault();
}

/**
 * Buttons of an activity, by status: cancel while it can still stop, resume or discard once interrupted.
 * @param props - The activity, the action handler and whether an action is pending.
 * @returns The buttons.
 */
function ActivityActions({ activity, onAction, busy }: Omit<ActivityItemProps, "reorder">): ReactNode {
  const { t } = useTranslation();
  if (activity.status === "interrupted") {
    return (
      <>
        <Button icon={RotateCcw} disabled={busy} onClick={() => onAction({ type: "resume", activity })}>
          {t("activity.actions.resume")}
        </Button>
        <Button variant="danger" icon={Trash2} disabled={busy} onClick={() => onAction({ type: "discard", activity })}>
          {t("activity.actions.discard")}
        </Button>
      </>
    );
  }
  if (activity.status !== "waiting" && activity.status !== "running") {
    return null;
  }
  const cancelling = activity.cancel_requested;
  return (
    <Button icon={X} disabled={busy || cancelling} onClick={() => onAction({ type: "cancel", activity })}>
      {t(cancelling ? "activity.actions.cancelling" : "activity.actions.cancel")}
    </Button>
  );
}

/**
 * Move-up and move-down buttons of a waiting activity (the keyboard way to reorder).
 * @param props - The activity, its place, the action handler and whether an action is pending.
 * @returns The buttons.
 */
function MoveButtons({ activity, reorder, onAction, busy }: Required<ActivityItemProps>): ReactNode {
  const { t } = useTranslation();
  return (
    <>
      <IconButton
        label={t("activity.actions.moveUp")}
        icon={ArrowUp}
        disabled={busy || reorder.index === 0}
        onClick={() => onAction({ type: "move", activity, position: reorder.index - 1 })}
      />
      <IconButton
        label={t("activity.actions.moveDown")}
        icon={ArrowDown}
        disabled={busy || reorder.index >= reorder.count - 1}
        onClick={() => onAction({ type: "move", activity, position: reorder.index + 1 })}
      />
    </>
  );
}

/**
 * One activity: kind, status, queue, progress, last message and its actions. Waiting activities can be
 * dragged onto another waiting activity of the same queue, or moved with the arrow buttons.
 * @param props - The activity, its place in the queue, the action handler and whether an action is pending.
 * @returns The list item.
 */
export function ActivityItem({ activity, reorder, onAction, busy }: ActivityItemProps): ReactNode {
  const { t } = useTranslation();
  const running = activity.status === "running";
  return (
    // Drag and drop is a pointer shortcut; the move buttons are the keyboard and screen-reader way to reorder.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <li
      className="activity-item"
      draggable={reorder !== undefined && !busy}
      onDragStart={reorder?.onDragStart}
      onDragOver={reorder === undefined ? undefined : allowDrop}
      onDrop={reorder?.onDrop}
    >
      <div className="activity-item__head">
        <span className="activity-item__kind">{activity.kind}</span>
        <Badge tone={STATUS_TONES[activity.status]}>{t(`activity.status.${activity.status}`)}</Badge>
      </div>
      <p className="activity-item__meta">{t("activity.queue", { queue: activity.queue })}</p>
      {running && (
        <progress
          className="activity-item__progress"
          value={activity.progress}
          max={1}
          aria-label={t("activity.progress", { value: activity.progress })}
        />
      )}
      {activity.message !== "" && <p className="activity-item__message">{activity.message}</p>}
      <div className="activity-item__actions">
        {reorder !== undefined && <MoveButtons activity={activity} reorder={reorder} onAction={onAction} busy={busy} />}
        <ActivityActions activity={activity} onAction={onAction} busy={busy} />
      </div>
    </li>
  );
}
