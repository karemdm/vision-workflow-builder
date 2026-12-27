import { JOB_STAGES, JOB_STATES, type JobFilters, type JobStage, type JobState } from "./dataApi";
import { JOBS_CURSOR, type SearchPatch } from "../common/url/dataParams";

/**
 * Picks the value of a parameter when it is one of the allowed ones.
 * @param value - The raw value, or `null` when absent.
 * @param allowed - The allowed values.
 * @returns The value, or `undefined` when it is absent or unknown.
 */
function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | undefined {
  return allowed.find((candidate) => candidate === value);
}

/**
 * Reads the job filters from the URL; unknown values are ignored so a hand-edited URL never breaks the page.
 * @param params - The query parameters.
 * @returns The filters.
 */
export function readJobFilters(params: URLSearchParams): JobFilters {
  const stage: JobStage | undefined = oneOf(params.get("stage"), JOB_STAGES);
  const state: JobState | undefined = oneOf(params.get("state"), JOB_STATES);
  const assignee = params.get("assignee")?.trim() ?? "";
  const filters: JobFilters = {};
  if (stage !== undefined) {
    filters.stage = stage;
  }
  if (state !== undefined) {
    filters.state = state;
  }
  if (assignee !== "") {
    filters.assignee = assignee;
  } else if (params.get("unassigned") === "1") {
    filters.unassigned = true;
  }
  return filters;
}

/**
 * Turns the filters of a submitted form into a URL patch; the job cursor is reset because the list changes.
 * @param form - The filter form data (stage, state, assignee and unassigned fields).
 * @returns The patch.
 */
export function filtersPatch(form: FormData): SearchPatch {
  const text = (name: string): string | null => {
    const value = form.get(name);
    return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
  };
  const assignee = text("assignee");
  return {
    stage: text("stage"),
    state: text("state"),
    assignee,
    unassigned: assignee === null && form.get("unassigned") === "1" ? "1" : null,
    [JOBS_CURSOR]: null,
  };
}

/**
 * Tells whether any job filter is set.
 * @param filters - The filters.
 * @returns True when at least one is set.
 */
export function hasJobFilters(filters: JobFilters): boolean {
  return Object.keys(filters).length > 0;
}
