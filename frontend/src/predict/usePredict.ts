import { useQuery } from "@tanstack/react-query";
import { retryUnlessRefused } from "../common/query/paging";
import { workflowKeys } from "../inference-graph/useWorkflow";
import { getWorkflowVersion } from "../inference-graph/workflowApi";

/**
 * Loads one saved workflow version with its document (shared with the editor's cache); nothing is asked until a
 * version is chosen.
 * @param projectId - The project.
 * @param version - The version number, or null when none is chosen yet.
 * @returns The query.
 */
export function useChosenVersion(projectId: string, version: number | null) {
  return useQuery({
    queryKey: workflowKeys.version(projectId, version),
    queryFn: () => getWorkflowVersion(projectId, version),
    enabled: version !== null,
    retry: retryUnlessRefused,
  });
}
