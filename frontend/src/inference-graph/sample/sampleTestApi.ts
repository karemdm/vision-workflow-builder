import { apiRequest } from "../../api/client";
import type { Activity } from "../../activity/activityApi";
import type { WorkflowDocument } from "../workflowApi";

/** Kind of the activities a test on a sample runs as (kept apart from the predictions). */
export const TEST_KIND = "workflow.test";

/** What a test sends (server `SampleTestRequest`). */
export interface SampleTestBody {
  /** The document to test: the editor's draft, saved or not. */
  document: WorkflowDocument;
  item_id: string;
  /** The saved version the draft started from, null when none. */
  base_number: number | null;
}

/** What happened to one block of the item (worker trace entry). */
export interface TraceEntry {
  node: string;
  /** Pinned `type@version`. */
  block: string;
  /** `source` (an input block), `ran`, `cached` or `skipped`. */
  status: string;
  seconds: number;
  /** The gate node that skipped it. */
  skipped_by: string | null;
  /** Number of entries per output port, then per list field (detections, tiles…). */
  counts: Record<string, Record<string, number>>;
}

/** Why the item failed; `node` is the block that failed, null when the image could not be read. */
export interface SampleError {
  code: string;
  message: string;
  node?: string | null;
}

/** The result of the tested item (server `ResultDetail`, the fields the editor reads). */
export interface SampleResult {
  result: {
    status: "done" | "failed";
    seconds: number;
    trace: TraceEntry[];
    error: SampleError | null;
  };
  /** Report of the Output block (regions in image coordinates), null without one. */
  report: { regions: unknown[] } | null;
  /** URL of each Output block file on disk (`overlay` is the full image with the regions drawn on it). */
  files: Partial<Record<"overlay" | "csv" | "json", string>>;
}

/**
 * Starts a test of a workflow document on one item, with interactive priority; no version is saved.
 * @param projectId - The project.
 * @param body - The document, the item and the version the draft started from.
 * @returns The waiting `workflow.test` activity (the server answers 202, accepted).
 * @throws ApiError 422 `workflow_invalid` (`params.issues`), 422 `validation_error` (the item is not in the project),
 *   409 `project_archived`, 404 `model_not_found`.
 */
export function startSampleTest(projectId: string, body: SampleTestBody): Promise<Activity> {
  return apiRequest<Activity>(`/projects/${encodeURIComponent(projectId)}/workflow/test`, { method: "POST" }, body);
}

/**
 * Reads the result of the tested item (the prediction results route reads both kinds of runs).
 * @param activityId - The `workflow.test` activity.
 * @param itemId - The tested item.
 * @returns The result, the report and the file links.
 * @throws ApiError 404 `result_not_found` while the item has no result yet.
 */
export function getSampleResult(activityId: string, itemId: string): Promise<SampleResult> {
  return apiRequest<SampleResult>(`/predictions/${encodeURIComponent(activityId)}/results/${encodeURIComponent(itemId)}`);
}
