import { JOB_STAGES, JOB_STATES, type JobFilters, type JobStage, type JobState } from "./dataApi";

/** Query parameter of the cursor of the task list. */
export const TASKS_CURSOR = "cursor";

/** Query parameter of the cursor of the items grid. */
export const ITEMS_CURSOR = "icursor";

/** Query parameter of the cursor of the job list. */
export const JOBS_CURSOR = "jcursor";

/** Query parameter of the job whose items the grid shows. */
export const JOB_PARAM = "job";

/**
 * Names the query parameter that holds how many rows come before the page of a cursor.
 * @param cursorParam - The cursor parameter.
 * @returns The offset parameter.
 */
export function offsetParamOf(cursorParam: string): string {
  return `${cursorParam}_n`;
}

/**
 * Reads how many rows come before the page on screen; cursors are opaque, so the count travels in the URL.
 * @param params - The query parameters.
 * @param cursorParam - The cursor parameter of the list.
 * @param cursor - The cursor on screen, `null` on the first page.
 * @returns 0 on the first page, the number in the URL on later ones, `null` when it is missing or not valid.
 */
export function readOffset(params: URLSearchParams, cursorParam: string, cursor: string | null): number | null {
  if (cursor === null) {
    return 0;
  }
  const raw = params.get(offsetParamOf(cursorParam)) ?? "";
  return /^\d{1,12}$/.test(raw) ? Number(raw) : null;
}

/** Changes to apply to a query string: a value sets the parameter, `null` removes it. */
export type SearchPatch = Readonly<Record<string, string | null>>;

/**
 * Applies a patch to a query string, keeping every other parameter.
 * @param search - The current query string, with or without "?".
 * @param patch - Parameters to set (a string) or remove (`null`).
 * @returns The new query string, starting with "?" (just "?" when it ends up empty).
 */
export function patchSearch(search: string, patch: SearchPatch): string {
  const params = new URLSearchParams(search);
  for (const [name, value] of Object.entries(patch)) {
    if (value === null || value === "") {
      params.delete(name);
    } else {
      params.set(name, value);
    }
  }
  return `?${params.toString()}`;
}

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
