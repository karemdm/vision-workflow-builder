import type { TFunction } from "i18next";
import type { Activity } from "../activity/activityApi";
import type { PredictionRequest } from "./predictApi";
import type { ClassTotal, ResultRow, RunSummary } from "./runResultsApi";

/** Classes named in the summary line before the rest fold into "+N more" (screen spec §4.2). */
export const TOP_CLASSES = 3;

/** The name of a class by id, from the project classes. */
export type ClassNames = ReadonlyMap<string, string>;

/**
 * Names a class for people: its project name, else its id (a class removed from the project after the run).
 * @param names - Class names by id.
 * @param classId - The class id.
 * @returns The name.
 */
export function className(names: ClassNames, classId: string): string {
  return names.get(classId) ?? classId;
}

/**
 * Writes the regions of some classes as "vehicle 4,211 · person 1,692".
 * @param classes - The class totals, most regions first.
 * @param names - Class names by id.
 * @param t - The translation function.
 * @returns The text, "" when there is no class.
 */
export function classCountsText(classes: readonly ClassTotal[], names: ClassNames, t: TFunction): string {
  return classes
    .map((total) => t("predict.detail.classCount", { name: className(names, total.class_id), count: total.regions }))
    .join(t("predict.detail.separator"));
}

/**
 * Counts the items a run has finished, done or failed.
 * @param summary - The counts of the run.
 * @returns The number of finished items.
 */
export function finishedOf(summary: RunSummary): number {
  return summary.done + summary.failed;
}

/**
 * Writes a time of a video as "m:ss" (or "h:mm:ss" past an hour).
 * @param seconds - Seconds from the start.
 * @returns The time.
 */
export function clockTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = String(whole % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

/**
 * Names the item of a result: its file name, or a fixed word when the item was removed from the project.
 * @param row - The result.
 * @param t - The translation function.
 * @returns The name.
 */
export function itemName(row: ResultRow, t: TFunction): string {
  return row.source_name ?? t("predict.tile.removed");
}

/**
 * The frame line of a video frame ("frame 120 · 0:04").
 * @param row - The result.
 * @param t - The translation function.
 * @returns The line, or `null` for an image.
 */
export function frameText(row: ResultRow, t: TFunction): string | null {
  if (row.frame_index === null) {
    return null;
  }
  return t("predict.tile.frame", { index: row.frame_index, time: clockTime(row.timestamp_seconds ?? 0) });
}

/**
 * The accessible name of a tile (screen spec §8): "{name}, 3 regions", "{name}, failed" or "{name}, not run yet",
 * with the frame line of a video frame.
 * @param row - The result.
 * @param t - The translation function.
 * @returns The name.
 */
export function tileLabel(row: ResultRow, t: TFunction): string {
  const frame = frameText(row, t);
  const name = frame === null ? itemName(row, t) : `${itemName(row, t)}${t("predict.detail.separator")}${frame}`;
  if (row.status === "failed") {
    return t("predict.tile.failed", { name });
  }
  if (row.status === "pending") {
    return t("predict.tile.notRun", { name });
  }
  return t("predict.tile.name", { name, count: row.region_count });
}

/**
 * Writes how long something took, rounded for people: "42 s", "21 min", "2 h 5 min".
 * @param milliseconds - The duration.
 * @param t - The translation function.
 * @returns The text.
 */
export function durationText(milliseconds: number, t: TFunction): string {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < 60) {
    return t("predict.duration.seconds", { count: seconds });
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return t("predict.duration.minutes", { count: minutes });
  }
  return t("predict.duration.hours", { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
}

/**
 * Builds the request that runs a failed prediction again on the same task or job with the same version.
 * @param run - The failed run.
 * @returns The request, or `null` when the scope cannot be rebuilt (picked items, whose ids are not stored).
 */
export function retryRequest(run: Activity): PredictionRequest | null {
  const scope = run.params.scope as { kind?: unknown; id?: unknown } | undefined;
  const version = run.params.workflow_version;
  if (typeof scope?.id !== "string" || (scope.kind !== "task" && scope.kind !== "job")) {
    return null;
  }
  const request: PredictionRequest = {
    scope: scope.kind === "task" ? { kind: "task", task_id: scope.id } : { kind: "job", job_id: scope.id },
  };
  if (typeof version === "number") {
    request.version_number = version;
  }
  return request;
}
