import { API_PREFIX, ApiError, apiRequest } from "../../../api/client";
import type { Activity } from "../../../activity/activityApi";
import { getActivity, queryOf } from "../../../data/dataApi";
import type { Paged } from "../../../common/query/paging";
import { RUN_KIND } from "../../../predict/predictApi";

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

/** A second-stage class attached to a region (Attach labels), best first. */
export interface RegionLabel {
  class_id: string;
  class_name: string;
  score: number;
}

/** One region of an item's report (the rows of `report_export.py`), in original image pixels. */
export interface Region {
  region_id: string;
  /** What the row is, such as `detection`, `instance` or `semantic_mask` (drawn without a box). */
  source: string;
  /** The workflow node that found it, when known. */
  source_node?: string | null;
  /** The block type of that node, when known. */
  source_block?: string | null;
  class_id: string;
  class_name: string;
  score: number;
  /** `[x0, y0, x1, y1]`. */
  box: [number, number, number, number];
  labels: RegionLabel[];
  /** RLE mask over the whole image; its foreground pixel count is `counts[1::2]` summed. */
  mask?: { width: number; height: number; counts: number[] } | null;
}

/** A workflow node that a gate skipped for this item. */
export interface SkippedNode {
  node: string;
  block: string;
  gate: string;
}

/** The report of one item (Output block), or what is left of it. */
export interface ItemReport {
  image: { content_hash: string; width: number; height: number } | null;
  regions: Region[];
  skipped_inputs: { input: string; gate: string }[];
  skipped_nodes: SkippedNode[];
}

/** The kinds of Output block files of an item. */
export type ItemFileKind = "overlay" | "csv" | "json";

/** Everything the viewer reads about one item (server `ResultDetail`). */
export interface ItemResult {
  item: ResultRow;
  /** The result document: status, trace and `error: {code, message, node} | null`. */
  result: Record<string, unknown>;
  /** `null` without an Output block or after a failure. */
  report: ItemReport | null;
  /** URL of each file on disk, by kind. */
  files: Partial<Record<ItemFileKind, string>>;
}

/**
 * Reads the result of one item of a run.
 * @param runId - The run.
 * @param itemId - The item.
 * @returns The result.
 * @throws ApiError 404 `result_not_found` when the item has no result file (not run yet, or removed from disk).
 */
export function getItemResult(runId: string, itemId: string): Promise<ItemResult> {
  return apiRequest<ItemResult>(runPath(runId, `results/${encodeURIComponent(itemId)}`));
}

/**
 * The URL of a whole-run export (streamed; it holds the items finished so far).
 * @param runId - The run.
 * @param format - CSV or JSON Lines.
 * @returns The absolute URL path.
 */
export function exportUrl(runId: string, format: "csv" | "jsonl"): string {
  return `${API_PREFIX}${runPath(runId, `export.${format}`)}`;
}
