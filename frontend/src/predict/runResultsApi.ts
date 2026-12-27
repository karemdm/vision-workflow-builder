import { ApiError, apiRequest } from "../api/client";
import type { Activity } from "../activity/activityApi";
import { getActivity, queryOf } from "../data/dataApi";
import type { Paged } from "../common/query/paging";
import { RUN_KIND } from "./predictApi";

/** Results per page of the results grid (screen spec §4.2). */
export const RESULT_PAGE_SIZE = 50;

/** Outcome of one item of a run (server `ResultRow.status`). */
export type ResultStatus = "done" | "failed" | "pending";

/** Status filters of the results grid; each is a value of the server `status` parameter. */
export const STATUS_FILTERS = ["with_regions", "nothing_found", "failed", "pending"] as const;

/** One of {@link STATUS_FILTERS}. */
export type StatusFilter = (typeof STATUS_FILTERS)[number];

/** One item of a run, in run order, also while the run goes on (server `ResultRow`). */
export interface ResultRow {
  item_id: string;
  /** File name of the item; `null` when the item was removed from the project. */
  source_name: string | null;
  /** "image" or "video_frame"; `null` when the item was removed. */
  kind: string | null;
  frame_index: number | null;
  timestamp_seconds: number | null;
  status: ResultStatus;
  seconds: number | null;
  region_count: number;
  /** Regions per class id. */
  class_counts: Record<string, number>;
  error_code: string | null;
}

/** Regions of one class over a run. */
export interface ClassTotal {
  class_id: string;
  regions: number;
  /** Items with at least one region of the class. */
  items: number;
}

/** Counts of a run (server `RunSummary`). */
export interface RunSummary {
  total: number;
  done: number;
  failed: number;
  pending: number;
  with_regions: number;
  nothing_found: number;
  regions: number;
  /** Totals per class, most regions first. */
  classes: ClassTotal[];
}

/** Filters of the results grid; absent means any. */
export interface ResultFilters {
  status?: StatusFilter;
  classId?: string;
}

/**
 * Builds the path of a results route of a run.
 * @param runId - The `workflow.run` activity.
 * @param rest - The route under the run.
 * @returns The path.
 */
function runPath(runId: string, rest: string): string {
  return `/predictions/${encodeURIComponent(runId)}/${rest}`;
}

/**
 * Reads a run and refuses an activity that is not a prediction of this project, as if it did not exist.
 * @param projectId - The project the run must belong to.
 * @param runId - The activity.
 * @returns The activity.
 * @throws ApiError 404 when it is missing, is not a prediction or belongs to another project.
 */
export async function getRun(projectId: string, runId: string): Promise<Activity> {
  const run = await getActivity(runId);
  if (run.kind !== RUN_KIND || run.project_id !== projectId) {
    throw new ApiError(404, "activity_not_found", "Not a prediction of this project");
  }
  return run;
}

/**
 * Lists one page of the items of a run in run order, pending ones included.
 * @param runId - The run.
 * @param filters - Status and class filters.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @param limit - Page size.
 * @returns The page.
 */
export function listResults(
  runId: string,
  filters: ResultFilters,
  cursor: string | null,
  limit: number = RESULT_PAGE_SIZE,
): Promise<Paged<ResultRow>> {
  const query = queryOf({ status: filters.status, class_id: filters.classId, limit, cursor });
  return apiRequest<Paged<ResultRow>>(runPath(runId, `results${query}`));
}

/**
 * Counts the items of a run per status and its regions per class.
 * @param runId - The run.
 * @returns The counts.
 */
export function getRunSummary(runId: string): Promise<RunSummary> {
  return apiRequest<RunSummary>(runPath(runId, "summary"));
}
