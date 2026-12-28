/** Query parameter of the cursor of the task list. */
export const TASKS_CURSOR = "cursor";

/** Query parameter of the cursor of the items grid. */
export const ITEMS_CURSOR = "icursor";

/** Query parameter of the cursor of the job list. */
export const JOBS_CURSOR = "jcursor";

/** Query parameter of the task whose images an Images tab shows (the Data page, the Import block screen). */
export const TASK_PARAM = "task";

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
