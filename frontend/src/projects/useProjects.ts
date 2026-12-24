import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getProject, listProjects, renameProject, setProjectArchived, type Project, type ProjectQuery } from "./projectsApi";

/** Query keys of the project lists; invalidating `all` refreshes every page and sort. */
export const projectKeys = {
  all: ["projects"] as const,
  /**
   * Key of one list state.
   * @param query - Sort, order, archived flag and cursor.
   * @returns The key.
   */
  list: (query: ProjectQuery) => ["projects", "list", query] as const,
  /**
   * Key of one project; it is below `all`, so archiving refreshes it too.
   * @param id - Project id.
   * @returns The key.
   */
  detail: (id: string) => ["projects", "detail", id] as const,
};

/**
 * Loads one project, for screens that need its state (archived).
 * @param id - Project id.
 * @returns The query.
 */
export function useProject(id: string) {
  return useQuery({ queryKey: projectKeys.detail(id), queryFn: () => getProject(id), enabled: id !== "" });
}

/**
 * Loads one page of the Projects list; the previous page stays on screen while the next one loads.
 * @param query - The list state from the URL.
 * @returns The query.
 */
export function useProjectList(query: ProjectQuery) {
  return useQuery({
    queryKey: projectKeys.list(query),
    queryFn: () => listProjects(query),
    placeholderData: keepPreviousData,
  });
}

/**
 * Renames a project and refreshes the lists.
 * @returns The mutation; its variable is `{ id, name }`.
 */
export function useRenameProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }): Promise<Project> => renameProject(id, name),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}

/**
 * Archives or unarchives a project and refreshes the lists.
 * @returns The mutation; its variable is `{ id, archive }`.
 */
export function useArchiveProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, archive }: { id: string; archive: boolean }): Promise<Project> => setProjectArchived(id, archive),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}
