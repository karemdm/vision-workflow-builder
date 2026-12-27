import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { retryUnlessRefused } from "../../common/query/paging";
import { projectKeys } from "../useProjects";
import { listProjects, type ListQuery } from "./listApi";

/**
 * Key of one list state; it is below `projectKeys.all`, so every project change refreshes the lists.
 * @param query - Search, state filter, sort, order and cursor.
 * @returns The key.
 */
export function listKey(query: ListQuery) {
  return [...projectKeys.all, "list", query] as const;
}

/**
 * Loads one page of the Home list; the previous page stays on screen while the next one loads.
 * @param query - The list state from the URL.
 * @param options - `enabled: false` leaves the query idle until it is needed.
 * @returns The query.
 */
export function useProjectList(query: ListQuery, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: listKey(query),
    queryFn: () => listProjects(query),
    placeholderData: keepPreviousData,
    retry: retryUnlessRefused,
    enabled: options.enabled ?? true,
  });
}
