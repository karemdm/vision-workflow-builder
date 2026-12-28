import type { TFunction } from "i18next";
import { ApiError } from "../../api/client";
import { describeError, type ErrorContext } from "../apiErrors";
import type { BlockUse } from "./settingsApi";

/** Refusals of a model import, each with its own sentence under `settings.models.errors`. */
const MODEL_IMPORT_CODES: ReadonlySet<string> = new Set([
  "model_already_imported",
  "model_invalid",
  "model_task_unsupported",
  "model_output_unsupported",
  "model_classes_missing",
  "model_classes_conflict",
]);

/**
 * Reads the blocks of a `model_in_use` error.
 * @param error - The thrown value.
 * @returns The block ids, or null when the error is not `model_in_use`.
 */
export function blocksInUse(error: unknown): string[] | null {
  if (!(error instanceof ApiError) || error.code !== "model_in_use") {
    return null;
  }
  const blocks = Array.isArray(error.params.blocks) ? (error.params.blocks as BlockUse[]) : [];
  return blocks.map((block) => block.block_id);
}

/**
 * Turns an API failure of the settings page into a translated message.
 * @param error - The thrown value.
 * @param t - The translation function.
 * @param context - The call that failed (the classes call words a bad name as a class problem).
 * @returns The message to show.
 */
export function describeSettingsError(error: unknown, t: TFunction, context: ErrorContext = "project"): string {
  const blocks = blocksInUse(error);
  if (blocks !== null) {
    return t("settings.models.inUse", { blocks: blocks.join(", ") });
  }
  if (error instanceof ApiError) {
    if (error.code === "activity_running") {
      return t("settings.danger.runningError");
    }
    if (error.code === "model_not_found") {
      return t("settings.models.notFound");
    }
    if (MODEL_IMPORT_CODES.has(error.code)) {
      return t(`settings.models.errors.${error.code}`);
    }
    if (error.code === "validation_error" && error.params.field === "path") {
      return t("settings.models.errors.path");
    }
  }
  return describeError(error, t, context).message;
}
