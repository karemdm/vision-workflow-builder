import { patchSearch, type SearchPatch } from "../../common/url/dataParams";
import { PROJECT_SORTS, STATE_FILTERS, type ListQuery, type ProjectSort, type StateFilter } from "./listApi";

/** What the list shows when the URL says nothing: active projects, most recently changed first. */
export const DEFAULT_QUERY: ListQuery = { q: "", state: "active", sort: "updated_at", order: "desc", cursor: null };

/** Query parameter of the page cursor; the pager writes it. */
export const LIST_CURSOR = "cursor";

/**
 * Tells whether a value is a sort key the server accepts.
 * @param value - A raw query value.
 * @returns True for name, created_at and updated_at.
 */
export function isProjectSort(value: string | null): value is ProjectSort {
  return PROJECT_SORTS.some((sort) => sort === value);
}

/**
 * Tells whether a value is a state filter the server accepts.
 * @param value - A raw query value.
 * @returns True for a lifecycle or a pipeline word.
 */
export function isStateFilter(value: string | null): value is StateFilter {
  return STATE_FILTERS.some((state) => state === value);
}

/**
 * Reads the list state from the URL; unknown values fall back to the defaults.
 * @param params - The URL query.
 * @returns Search, state, sort, order and cursor.
 */
export function parseListQuery(params: URLSearchParams): ListQuery {
  const sort = params.get("sort");
  const order = params.get("order");
  const state = params.get("state");
  const cursor = params.get(LIST_CURSOR);
  return {
    q: params.get("q")?.trim() ?? DEFAULT_QUERY.q,
    state: isStateFilter(state) ? state : DEFAULT_QUERY.state,
    sort: isProjectSort(sort) ? sort : DEFAULT_QUERY.sort,
    order: order === "asc" || order === "desc" ? order : DEFAULT_QUERY.order,
    cursor: cursor !== null && cursor !== "" ? cursor : null,
  };
}

/**
 * Builds the URL change for a change of the list state: values equal to the default leave the URL, and the page
 * goes back to the first one (the cursor belongs to the old search, filter and sort).
 * @param change - The parts that change.
 * @returns A patch for `patchSearch`.
 */
export function listPatch(change: Partial<Omit<ListQuery, "cursor">>): SearchPatch {
  const patch: Record<string, string | null> = { [LIST_CURSOR]: null, [`${LIST_CURSOR}_n`]: null };
  for (const [key, value] of Object.entries(change)) {
    patch[key] = value === DEFAULT_QUERY[key as keyof ListQuery] ? null : value;
  }
  return patch;
}

/**
 * Applies a change of the list state to a query string.
 * @param search - The current query string.
 * @param change - The parts that change.
 * @returns The new query string.
 */
export function changeListSearch(search: string, change: Partial<Omit<ListQuery, "cursor">>): string {
  return patchSearch(search, listPatch(change));
}
