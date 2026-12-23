import { CircleCheck, CirclePause, Hourglass, LoaderCircle, type LucideIcon } from "lucide-react";

/** Sections of the activity queue (01-product §4). */
export type ActivitySectionId = "running" | "waiting" | "done" | "interrupted";

/** One section with its icon; texts are the i18n keys `activity.sections.<id>.*`. */
export interface ActivitySection {
  id: ActivitySectionId;
  icon: LucideIcon;
}

/** Sections in display order. */
export const ACTIVITY_SECTIONS: readonly ActivitySection[] = [
  { id: "running", icon: LoaderCircle },
  { id: "waiting", icon: Hourglass },
  { id: "done", icon: CircleCheck },
  { id: "interrupted", icon: CirclePause },
];

/** Number of jobs in each section. */
export type ActivityCounts = Readonly<Record<ActivitySectionId, number>>;

/** Counts while the queue is not connected yet (the shell has no jobs). */
export const EMPTY_ACTIVITY: ActivityCounts = { running: 0, waiting: 0, done: 0, interrupted: 0 };

/**
 * Counts the jobs that need attention: running, waiting and interrupted (the Activity badge).
 * @param counts - Jobs per section.
 * @returns The badge number.
 */
export function activeJobCount(counts: ActivityCounts): number {
  return counts.running + counts.waiting + counts.interrupted;
}
