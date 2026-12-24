import { apiRequest } from "../api/client";
import type { ActivitySectionId } from "./activity";

/** Lifecycle state of an activity (server `ActivityStatus`). */
export type ActivityStatus = "waiting" | "running" | "done" | "failed" | "cancelled" | "interrupted";

/** An activity as the API returns it. */
export interface Activity {
  id: string;
  kind: string;
  project_id: string | null;
  queue: string;
  priority: "interactive" | "normal" | "background";
  position: number;
  status: ActivityStatus;
  created_at: string;
  updated_at: string;
  progress: number;
  message: string;
  after: string | null;
  resumable: "exact" | "epoch" | "no";
  cancel_requested: boolean;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  params: Record<string, unknown>;
}

/** One page of activities (cursor pagination). */
export interface ActivityPage {
  items: Activity[];
  next_cursor: string | null;
  total: number;
  total_is_estimate: boolean;
}

/** Statuses and order of each section of the queue. */
interface SectionQuery {
  statuses: readonly ActivityStatus[];
  sort: "created_at" | "updated_at" | "position";
  order: "asc" | "desc";
}

/** What each section lists: waiting in run order, finished ones newest first. */
export const SECTION_QUERIES: Readonly<Record<ActivitySectionId, SectionQuery>> = {
  running: { statuses: ["running"], sort: "created_at", order: "asc" },
  waiting: { statuses: ["waiting"], sort: "position", order: "asc" },
  done: { statuses: ["done", "failed", "cancelled"], sort: "updated_at", order: "desc" },
  interrupted: { statuses: ["interrupted"], sort: "updated_at", order: "desc" },
};

/** Statuses after which an activity does not change by itself: finished ones and interrupted ones. */
export const FINAL_STATUSES: readonly ActivityStatus[] = [
  ...SECTION_QUERIES.done.statuses,
  ...SECTION_QUERIES.interrupted.statuses,
];

/**
 * Tells whether an activity status is final.
 * @param status - The status.
 * @returns True when the activity will not change without someone acting on it.
 */
export function isFinalStatus(status: ActivityStatus): boolean {
  return FINAL_STATUSES.includes(status);
}

/**
 * Builds the path of one activity action.
 * @param id - Activity id.
 * @param action - Action segment.
 * @returns The route path.
 */
function actionPath(id: string, action: string): string {
  return `/activities/${encodeURIComponent(id)}/${action}`;
}

/**
 * Lists one page of a section.
 * @param section - The section.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @param limit - Page size.
 * @returns The page.
 */
export function listActivities(section: ActivitySectionId, cursor: string | null, limit: number): Promise<ActivityPage> {
  const query = SECTION_QUERIES[section];
  const search = new URLSearchParams({ sort: query.sort, order: query.order, limit: String(limit) });
  for (const status of query.statuses) {
    search.append("status", status);
  }
  if (cursor !== null) {
    search.set("cursor", cursor);
  }
  return apiRequest<ActivityPage>(`/activities?${search.toString()}`);
}

/**
 * Cancels a waiting or running activity.
 * @param id - Activity id.
 * @returns The updated activity.
 */
export function cancelActivity(id: string): Promise<Activity> {
  return apiRequest<Activity>(actionPath(id, "cancel"), { method: "POST" });
}

/**
 * Puts an interrupted activity back in its queue.
 * @param id - Activity id.
 * @returns The waiting activity.
 */
export function resumeActivity(id: string): Promise<Activity> {
  return apiRequest<Activity>(actionPath(id, "resume"), { method: "POST" });
}

/**
 * Gives up an interrupted activity.
 * @param id - Activity id.
 * @returns The cancelled activity.
 */
export function discardActivity(id: string): Promise<Activity> {
  return apiRequest<Activity>(actionPath(id, "discard"), { method: "POST" });
}

/**
 * Moves a waiting activity inside its queue.
 * @param id - Activity id.
 * @param position - Zero-based index among the waiting activities of its queue.
 * @param queue - Queue of the activity (the server refuses a move to another queue).
 * @returns The moved activity.
 */
export function moveActivity(id: string, position: number, queue: string): Promise<Activity> {
  return apiRequest<Activity>(actionPath(id, "position"), { method: "PATCH" }, { position, queue });
}
