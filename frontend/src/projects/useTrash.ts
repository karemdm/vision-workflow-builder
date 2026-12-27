import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { retryUnlessRefused } from "../common/query/paging";
import { getDeleteImpact, moveProjectToTrash, restoreProject } from "./trashApi";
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

/**
 * Brings a project back from the trash (the Undo of the toast) and refreshes the lists.
 * @returns The mutation; its variable is the project id.
 */
export function useRestoreProject() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => restoreProject(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}
