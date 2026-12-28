/**
 * The words of a block run in the Last run panel (screen spec project-canvas §6.2): its name ("run #4"), when it
 * started, how long it took, why it failed, and why a removal of its files was refused.
 */
import type { TFunction } from "i18next";
import { ApiError } from "../api/client";
import { formatDuration } from "../common/format/formatters";
import type { RunRow } from "./runFilesApi";

/** Error code of a call that could not reach the server. */
const NETWORK = "network_error";

/**
 * Formats a server time as a short date and time.
 * @param iso - The ISO time.
 * @param language - Interface language code.
 * @returns For example "25 Dec 2026, 14:02".
 */
export function formatWhen(iso: string, language: string): string {
  return new Intl.DateTimeFormat(language, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
}

/**
 * The number of a run in the history of its block: the oldest is #1. Unknown when the server only estimates the total.
 * @param total - Runs of the block.
 * @param estimate - Whether the total is an estimate.
 * @param position - The run's place from the newest, 0 for the newest.
 * @returns The number, or null.
 */
export function runNumber(total: number, estimate: boolean, position: number): number | null {
  return estimate || position >= total ? null : total - position;
}

/**
 * The name of a run: "run #4", or "the run of 25 Dec 2026, 14:02" when its number is unknown.
 * @param run - The run.
 * @param number - Its number, or null.
 * @param t - The translation function.
 * @param language - Interface language code.
 * @returns The name.
 */
export function runName(run: RunRow, number: number | null, t: TFunction, language: string): string {
  return number === null ? t("canvas.lastRun.runOf", { date: formatWhen(run.created_at, language) }) : t("canvas.lastRun.runNumber", { number });
}

/**
 * How long a finished run took.
 * @param run - The run.
 * @returns For example "38:02", or null while it runs or when a time is missing.
 */
export function runDuration(run: RunRow): string | null {
  if (run.started_at === null || run.finished_at === null) {
    return null;
  }
  return formatDuration((new Date(run.finished_at).getTime() - new Date(run.started_at).getTime()) / 1000);
}

/**
 * Why a run did not succeed, in words.
 * @param run - The run.
 * @param t - The translation function.
 * @returns The reason, or null for a run without an error.
 */
export function runErrorText(run: RunRow, t: TFunction): string | null {
  if (run.error === null) {
    return null;
  }
  return t(`canvas.runErrors.${run.error.code}`, { ...run.error.params, block: "", defaultValue: run.error.message });
}

/**
 * Why a removal of run files failed: the refusals of `canvas.fileErrors`, no connection, or a plain sentence.
 * @param error - The error of the removal.
 * @param t - The translation function.
 * @returns The reason.
 */
export function fileErrorText(error: unknown, t: TFunction): string {
  if (error instanceof ApiError) {
    if (error.code === NETWORK) {
      return t("canvas.lastRun.network");
    }
    const known = t(`canvas.fileErrors.${error.code}`, { defaultValue: "" });
    if (known !== "") {
      return known;
    }
  }
  return t("canvas.lastRun.failed");
}
