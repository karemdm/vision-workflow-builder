import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { retryUnlessRefused } from "../common/query/paging";
import {
  deleteProjectForGood,
  emptyTrash,
  getDeleteImpact,
  getTrashTotals,
  listTrash,
  moveProjectToTrash,
  restoreProject,
} from "./trashApi";
import { projectKeys } from "./useProjects";

/**
 * Reads what moving a project to the trash takes with it, fresh each time the dialog opens.
 * @param id - Project id.
 * @returns The query.
 */
export function useDeleteImpact(id: string) {
  return useQuery({
    queryKey: [...projectKeys.all, "delete-impact", id] as const,
    queryFn: () => getDeleteImpact(id),
    gcTime: 0,
    retry: retryUnlessRefused,
  });
}

/**
 * Moves a project to the trash and refreshes every project list and detail.
 * @returns The mutation; its variable is the project id.
 */
export function useMoveToTrash() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => moveProjectToTrash(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}

/** What a restore needs: the project, and a new name after a `project_name_taken` refusal. */
export interface RestoreInput {
  id: string;
  name?: string;
}

/**
 * Brings a project back from the trash (the Undo of the toast, or Restore in the Trash) and refreshes the lists.
 * @returns The mutation; its variable is the project id, or an id with the new name.
 */
export function useRestoreProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: string | RestoreInput) => {
      const { id, name } = typeof input === "string" ? { id: input, name: undefined } : input;
      return restoreProject(id, name);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}

/**
 * Key of the Trash queries; it is below `projectKeys.all`, so every project change refreshes them.
 * @param parts - What tells the query apart.
 * @returns The key.
 */
function trashKey(...parts: readonly unknown[]) {
  return [...projectKeys.all, "trash", ...parts] as const;
}

/**
 * Loads one page of the Trash; the previous page stays on screen while the next one loads.
 * @param cursor - Cursor of the page, null for the first.
 * @returns The query.
 */
export function useTrashList(cursor: string | null) {
  return useQuery({
    queryKey: trashKey("page", cursor),
    queryFn: () => listTrash(cursor),
    placeholderData: keepPreviousData,
    retry: retryUnlessRefused,
  });
}

/**
 * Counts the projects in the Trash with one tiny request, for the "Trash (3)" link of Home.
 * @returns The query; `data.total` is the count.
 */
export function useTrashCount() {
  return useQuery({ queryKey: trashKey("count"), queryFn: () => listTrash(null, 1), retry: retryUnlessRefused });
}

/**
 * Adds up how many projects the Trash holds and the bytes emptying it frees.
 * @returns The query.
 */
export function useTrashTotals() {
  return useQuery({ queryKey: trashKey("totals"), queryFn: getTrashTotals, retry: retryUnlessRefused });
}

/**
 * Deletes one project of the Trash for good and refreshes the lists.
 * @returns The mutation; its variable is the project id.
 */
export function useDeleteForGood() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => deleteProjectForGood(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}

/**
 * Empties the Trash and refreshes the lists.
 * @returns The mutation.
 */
export function useEmptyTrash() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: emptyTrash,
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}
