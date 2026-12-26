import { apiRequest } from "../api/client";
import type { Activity, ActivityPage } from "../activity/activityApi";
import { queryOf } from "../data/dataApi";

/** Kind of the activities a prediction runs as. */
export const RUN_KIND = "workflow.run";

/** What a prediction runs over (server `PredictionScope`); "items" arrives with the item picker. */
export type ScopeKind = "task" | "job" | "items";

/** The scope a prediction is started with. */
export interface PredictionScope {
  kind: ScopeKind;
  task_id?: string;
  job_id?: string;
  item_ids?: string[];
}

/** Body of `POST /projects/{pid}/predictions` (the priority is always normal). */
export interface PredictionRequest {
  scope: PredictionScope;
  /** Saved workflow version; the latest when absent. */
  version_number?: number;
}

/** What the runs list needs from a `workflow.run` activity, read from its params and result. */
export interface RunFacts {
  /** Name of what it runs over, as the server stored it (a task name, "task / 2", "12 items"). */
  scopeLabel: string;
  /** Workflow version it runs, or null when the activity does not say. */
  version: number | null;
  /** Number of items in the run. */
  total: number;
  /** Items finished (done or failed) so far, from the result when it ended, else from the progress. */
  finished: number;
  /** Items that failed; known only once the run is done. */
  failed: number | null;
  /** Error message of a failed run, if any. */
  errorMessage: string | null;
}

/**
 * Starts a prediction.
 * @param projectId - The project.
 * @param request - The scope and the optional version.
 * @returns The waiting `workflow.run` activity (the server answers 202, accepted).
 * @throws ApiError 422 `prediction_no_output`, 404 `workflow_version_not_found`, `task_not_found`, `job_not_found`,
 *   `model_not_found`, 409 `project_archived` or 422 `validation_error`.
 */
export function startPrediction(projectId: string, request: PredictionRequest): Promise<Activity> {
  return apiRequest<Activity>(`/projects/${encodeURIComponent(projectId)}/predictions`, { method: "POST" }, request);
}

/**
 * Lists one page of the predictions of a project, newest first.
 * @param projectId - The project.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @param limit - Page size.
 * @returns The page of `workflow.run` activities.
 */
export function listRuns(projectId: string, cursor: string | null, limit: number): Promise<ActivityPage> {
  const query = queryOf({ kind: RUN_KIND, project_id: projectId, sort: "created_at", order: "desc", limit, cursor });
  return apiRequest<ActivityPage>(`/activities${query}`);
}

/**
 * Reads a whole number from an unknown value.
 * @param value - Any value.
 * @returns The number, or null when it is not a non-negative integer.
 */
function count(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/**
 * Reads the facts the runs list shows from a `workflow.run` activity; missing fields fall back to safe values.
 * @param activity - The activity.
 * @returns Its facts.
 */
export function runFacts(activity: Activity): RunFacts {
  const { params, result, error } = activity;
  const scope = typeof params.scope === "object" && params.scope !== null ? (params.scope as Record<string, unknown>) : {};
  const total = count(params.item_count) ?? count(result?.items) ?? 0;
  const done = count(result?.done);
  const failed = count(result?.failed);
  const fromResult = done === null ? null : done + (failed ?? 0);
  return {
    scopeLabel: typeof scope.label === "string" ? scope.label : "",
    version: count(params.workflow_version),
    total,
    finished: fromResult ?? Math.min(total, Math.round(activity.progress * total)),
    failed,
    errorMessage: typeof error?.message === "string" ? error.message : null,
  };
}
