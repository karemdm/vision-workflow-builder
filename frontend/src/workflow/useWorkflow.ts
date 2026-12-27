import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { Paged } from "../common/query/paging";
import { retryUnlessRefused } from "../common/query/paging";
import {
  getWorkflowVersion,
  listBlocks,
  listWorkflowVersions,
  saveWorkflowVersion,
  type SaveVersionBody,
  type SavedVersion,
  type WorkflowVersion,
  type WorkflowVersionSummary,
} from "./workflowApi";

/** Query keys of the workflow editor. */
export const workflowKeys = {
  /**
   * Key of one version of the workflow of a project.
   * @param projectId - The project.
   * @param version - The version number, or `null` for the latest.
   * @returns The key.
   */
  version: (projectId: string, version: number | null) => ["workflow", projectId, "version", version ?? "latest"] as const,
  /**
   * Key of the version list of a project.
   * @param projectId - The project.
   * @returns The key.
   */
  versions: (projectId: string) => ["workflow", projectId, "versions"] as const,
  /**
   * Key of the save mutation of a project, so the editor can tell a save is in flight.
   * @param projectId - The project.
   * @returns The key.
   */
  save: (projectId: string) => ["workflow", projectId, "save"] as const,
  /** Key of the block catalog, the same for every project. */
  blocks: ["workflow", "blocks"] as const,
};

/**
 * Loads a saved workflow version; a 4xx answer (no version yet) is not retried.
 * @param projectId - The project.
 * @param version - The version number, or `null` for the latest.
 * @returns The query.
 */
export function useWorkflowVersion(projectId: string, version: number | null) {
  return useQuery({
    queryKey: workflowKeys.version(projectId, version),
    queryFn: () => getWorkflowVersion(projectId, version),
    retry: retryUnlessRefused,
  });
}

/**
 * Loads the newest versions of the workflow of a project, for the version picker.
 * @param projectId - The project.
 * @returns The query.
 */
export function useWorkflowVersions(projectId: string) {
  return useQuery({
    queryKey: workflowKeys.versions(projectId),
    queryFn: () => listWorkflowVersions(projectId),
    retry: retryUnlessRefused,
  });
}

/**
 * Loads the block catalog once per session: it only changes when the server is updated.
 * @returns The query.
 */
export function useBlockCatalog() {
  return useQuery({ queryKey: workflowKeys.blocks, queryFn: listBlocks, staleTime: Infinity, retry: retryUnlessRefused });
}

/**
 * Puts a saved version in the cache: as the latest version, under its number, and first in the version list, so the
 * editor opens it and the picker lists it as the latest at once (the list is then fetched again).
 * @param client - The query client.
 * @param projectId - The project.
 * @param version - The saved version.
 */
export function cacheSavedVersion(client: QueryClient, projectId: string, version: WorkflowVersion): void {
  client.setQueryData(workflowKeys.version(projectId, null), version);
  client.setQueryData(workflowKeys.version(projectId, version.number), version);
  client.setQueryData<Paged<WorkflowVersionSummary>>(workflowKeys.versions(projectId), (page) => {
    if (page === undefined || page.items.some((item) => item.number === version.number)) {
      return page;
    }
    const { id, project_id, number, content_hash, note, created_at } = version;
    return { ...page, items: [{ id, project_id, number, content_hash, note, created_at }, ...page.items], total: page.total + 1 };
  });
  void client.invalidateQueries({ queryKey: workflowKeys.versions(projectId) });
}

/**
 * Saves the workflow of a project as a new version (screen spec §3.8) and caches the answer. `onSaved` runs first (and
 * is awaited), before the cache opens the new version (which mounts a new editor), so the editor can still clear its
 * local draft and write the URL the new editor opens with.
 * @param projectId - The project.
 * @param onSaved - Runs with the answer before it is cached.
 * @returns The mutation; its variable is the save body.
 */
export function useSaveWorkflow(projectId: string, onSaved: (saved: SavedVersion) => void | Promise<void>) {
  const client = useQueryClient();
  return useMutation<SavedVersion, Error, SaveVersionBody>({
    mutationKey: workflowKeys.save(projectId),
    mutationFn: (body) => saveWorkflowVersion(projectId, body),
    onSuccess: async (saved) => {
      await onSaved(saved);
      cacheSavedVersion(client, projectId, saved.version);
    },
  });
}
