import type { TFunction } from "i18next";
import { ApiError } from "../api/client";

/** Part of a form an API error belongs to; null means the error is about the request as a whole. */
export type ErrorField = "name" | "classes" | null;

/** An API error ready to show. */
export interface DescribedError {
  field: ErrorField;
  message: string;
}

/**
 * Tells whether a 422 body names the `name` field (the server lists `loc` paths such as ["body", "name"]).
 * @param params - Params of the error envelope.
 * @returns True when one problem points at `name`.
 */
function pointsAtName(params: Record<string, unknown>): boolean {
  const problems = Array.isArray(params.errors) ? (params.errors as unknown[]) : [];
  return problems.some((problem) => {
    const loc = typeof problem === "object" && problem !== null && "loc" in problem ? problem.loc : null;
    return Array.isArray(loc) && loc.includes("name");
  });
}

/**
 * Turns an API failure into a translated message and the field it belongs to.
 * @param error - The thrown value.
 * @param t - The translation function.
 * @returns The field and the message.
 */
export function describeError(error: unknown, t: TFunction): DescribedError {
  if (!(error instanceof ApiError)) {
    return { field: null, message: t("projects.errors.generic") };
  }
  const name = typeof error.params.name === "string" ? error.params.name : "";
  switch (error.code) {
    case "project_name_taken":
      return { field: "name", message: t("projects.errors.nameTaken", { name }) };
    case "class_name_taken":
      return { field: "classes", message: t("projects.errors.classTaken", { name }) };
    case "project_archived":
      return { field: null, message: t("projects.errors.archived") };
    case "project_not_found":
      return { field: null, message: t("projects.errors.notFound") };
    case "network_error":
      return { field: null, message: t("projects.errors.network") };
    case "validation_error":
      return validationError(error, t);
    default:
      return { field: null, message: t("projects.errors.generic") };
  }
}

/**
 * Describes a `validation_error`: an empty or too long name, or another invalid value.
 * @param error - The error.
 * @param t - The translation function.
 * @returns The field and the message.
 */
function validationError(error: ApiError, t: TFunction): DescribedError {
  if (error.params.field === "name" || pointsAtName(error.params)) {
    const max = typeof error.params.max === "number" ? error.params.max : null;
    return {
      field: "name",
      message: max === null ? t("projects.errors.nameInvalid") : t("projects.errors.nameTooLong", { max }),
    };
  }
  return { field: null, message: t("projects.errors.generic") };
}
