import type { TFunction } from "i18next";
import { ApiError } from "../api/client";

/** Part of a form an API error belongs to; null means the error is about the request as a whole. */
export type ErrorField = "name" | "classes" | null;

/** An API error ready to show. */
export interface DescribedError {
  field: ErrorField;
  message: string;
}

/** The call that failed: the project itself (create, rename), its class list, or a Trash action (restore, delete for good, empty). */
export type ErrorContext = "project" | "classes" | "trash";

/**
 * Tells whether a 422 body has a problem whose `loc` path (such as ["body", "classes", 0, "name"]) contains a part.
 * @param params - Params of the error envelope.
 * @param part - The path part to look for.
 * @returns True when one problem points at it.
 */
function pointsAt(params: Record<string, unknown>, part: string): boolean {
  const problems = Array.isArray(params.errors) ? (params.errors as unknown[]) : [];
  return problems.some((problem) => {
    const loc = typeof problem === "object" && problem !== null && "loc" in problem ? problem.loc : null;
    return Array.isArray(loc) && loc.includes(part);
  });
}

/**
 * Turns an API failure into a translated message and the field it belongs to.
 * @param error - The thrown value.
 * @param t - The translation function.
 * @param context - The call that failed; a name problem of the classes call belongs to the classes, not the project.
 * @returns The field and the message.
 */
export function describeError(error: unknown, t: TFunction, context: ErrorContext = "project"): DescribedError {
  if (!(error instanceof ApiError)) {
    return { field: null, message: t("projects.errors.generic") };
  }
  const name = typeof error.params.name === "string" ? error.params.name : "";
  switch (error.code) {
    case "project_name_taken":
      return typeof error.params.suggestion === "string"
        ? { field: "name", message: t("projects.errors.nameTakenSuggestion", { name, suggestion: error.params.suggestion }) }
        : { field: "name", message: t("projects.errors.nameTaken", { name }) };
    case "class_name_taken":
      return { field: "classes", message: t("projects.errors.classTaken", { name }) };
    case "project_archived":
      return { field: null, message: t("projects.errors.archived") };
    case "project_not_found":
      return { field: null, message: t("projects.errors.notFound") };
    case "activity_running":
      return { field: null, message: t(context === "trash" ? "projects.errors.purgeBusy" : "projects.errors.activityRunning") };
    case "project_not_in_trash":
      return { field: null, message: t("projects.errors.notInTrash") };
    case "project_purge_pending":
      return { field: null, message: t("projects.errors.purgePending") };
    case "network_error":
      return { field: null, message: t("projects.errors.network") };
    case "validation_error":
      return validationError(error, t, context);
    default:
      return error.status === 422 ? validationError(error, t, context) : { field: null, message: t("projects.errors.generic") };
  }
}

/**
 * Describes a `validation_error`: an empty or too long name, or another invalid value.
 * @param error - The error.
 * @param t - The translation function.
 * @param context - The call that failed.
 * @returns The field and the message.
 */
function validationError(error: ApiError, t: TFunction, context: ErrorContext): DescribedError {
  const max = typeof error.params.max === "number" ? error.params.max : null;
  if (context === "classes" || pointsAt(error.params, "classes")) {
    return {
      field: "classes",
      message: max === null ? t("projects.errors.classInvalid") : t("projects.errors.classTooLong", { max }),
    };
  }
  if (error.params.field === "name" || pointsAt(error.params, "name")) {
    return {
      field: "name",
      message: max === null ? t("projects.errors.nameInvalid") : t("projects.errors.nameTooLong", { max }),
    };
  }
  return { field: null, message: t("projects.errors.generic") };
}
