import { PROJECT_SORTS, type ProjectQuery, type ProjectSort } from "./projectsApi";

/** What the list shows when the URL says nothing: newest first, archived hidden. */
export const DEFAULT_QUERY: ProjectQuery = { sort: "created_at", order: "desc", archived: false, cursor: null };

/**
 * Tells whether a value is a sort key the server accepts.
 * @param value - A raw query value.
 * @returns True for name, created_at and updated_at.
 */
export function isProjectSort(value: string | null): value is ProjectSort {
  return PROJECT_SORTS.some((sort) => sort === value);
}

/**
 * Reads the list state from the URL; unknown values fall back to the defaults.
 * @param params - The URL query.
 * @returns The sort, order, archived flag and cursor.
 */
export function parseProjectQuery(params: URLSearchParams): ProjectQuery {
  const sort = params.get("sort");
  const order = params.get("order");
  const cursor = params.get("cursor");
  return {
    sort: isProjectSort(sort) ? sort : DEFAULT_QUERY.sort,
    order: order === "asc" || order === "desc" ? order : DEFAULT_QUERY.order,
    archived: params.get("archived") === "1",
    cursor: cursor !== null && cursor !== "" ? cursor : null,
  };
}

/**
 * Writes the list state as a query string; values equal to the defaults are left out.
 * @param query - The list state.
 * @returns The query string, starting with "?" (empty when everything is a default).
 */
export function buildProjectSearch(query: ProjectQuery): string {
  const params = new URLSearchParams();
  if (query.sort !== DEFAULT_QUERY.sort) {
    params.set("sort", query.sort);
  }
  if (query.order !== DEFAULT_QUERY.order) {
    params.set("order", query.order);
  }
  if (query.archived) {
    params.set("archived", "1");
  }
  if (query.cursor !== null) {
    params.set("cursor", query.cursor);
  }
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}
