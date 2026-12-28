import type { Activity } from "../activity/activityApi";

/** Kind of the activities a prediction runs as. */
export const RUN_KIND = "workflow.run";

/** What the run header and viewer need from a `workflow.run` activity, read from its params and result. */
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
 * Reads a whole number from an unknown value.
 * @param value - Any value.
 * @returns The number, or null when it is not a non-negative integer.
 */
function count(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/**
 * Reads the facts the run screens show from a `workflow.run` activity; missing fields fall back to safe values.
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
