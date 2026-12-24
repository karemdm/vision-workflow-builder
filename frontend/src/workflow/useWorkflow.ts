import { useQuery } from "@tanstack/react-query";
import { retryUnlessRefused } from "../data/useData";
import { getWorkflowVersion, listBlocks, listWorkflowVersions } from "./workflowApi";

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
