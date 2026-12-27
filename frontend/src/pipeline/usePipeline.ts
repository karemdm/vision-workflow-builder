/**
 * TanStack Query keys and hooks of the project pipeline: the block catalogue, the canvas versions, validation and
 * the block states (13 §7.1). Follows `workflow/useWorkflow.ts`.
 */
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { retryUnlessRefused, type Paged } from "../common/query/paging";
import {
  getPipelineVersion,
  listPipelineBlocks,
  listPipelineVersions,
  pipelineConflict,
  savePipelineVersion,
  validatePipeline,
  type PipelineCheck,
  type PipelineDocument,
  type PipelineVersion,
  type PipelineVersionSummary,
  type SavePipelineBody,
  type SavedPipelineVersion,
} from "./pipelineApi";
import { getPipelineState, type BlockStateEntry, type PipelineState } from "./pipelineStateApi";

/** Query keys of the project pipeline; every project key starts with `["pipeline", projectId]`. */
export const pipelineKeys = {
  /** Key of the canvas block catalogue, the same for every project. */
  blocks: ["pipeline", "blocks"] as const,
  /**
   * Key of everything cached for the pipeline of a project.
   * @param projectId - The project.
   * @returns The key.
   */
  project: (projectId: string) => ["pipeline", projectId] as const,
  /**
   * Key of the version list of a project.
   * @param projectId - The project.
   * @returns The key.
   */
  versions: (projectId: string) => ["pipeline", projectId, "versions"] as const,
  /**
   * Key of one canvas version of a project.
   * @param projectId - The project.
   * @param number - The version number, or `null` for the latest.
   * @returns The key.
   */
  version: (projectId: string, number: number | null) => ["pipeline", projectId, "version", number ?? "latest"] as const,
  /**
   * Key of the save mutation of a project, so the canvas can tell a save is in flight.
   * @param projectId - The project.
   * @returns The key.
   */
  save: (projectId: string) => ["pipeline", projectId, "save"] as const,
  /**
   * Key of the block states of a project.
   * @param projectId - The project.
   * @returns The key.
   */
  state: (projectId: string) => ["pipeline", projectId, "state"] as const,
};

/**
 * Loads the canvas block catalogue once per session: it only changes when the server is updated.
 * @returns The query.
 */
export function usePipelineBlocks() {
  return useQuery({ queryKey: pipelineKeys.blocks, queryFn: listPipelineBlocks, staleTime: Infinity, retry: retryUnlessRefused });
}

/**
 * Loads the newest canvas versions of a project, for the version menu.
 * @param projectId - The project.
 * @returns The query.
 */
export function usePipelineVersions(projectId: string) {
  return useQuery({
    queryKey: pipelineKeys.versions(projectId),
    queryFn: () => listPipelineVersions(projectId),
    retry: retryUnlessRefused,
  });
}

/**
 * Loads a saved canvas version; a 4xx answer (no version yet) is not retried.
 * @param projectId - The project.
 * @param number - The version number, or `null` for the latest.
 * @returns The query.
 */
export function usePipelineVersion(projectId: string, number: number | null) {
  return useQuery({
    queryKey: pipelineKeys.version(projectId, number),
    queryFn: () => getPipelineVersion(projectId, number),
    retry: retryUnlessRefused,
  });
}

/**
 * Loads the state of every block of a project.
 * @param projectId - The project.
 * @returns The query.
 */
export function usePipelineState(projectId: string) {
  return useQuery({ queryKey: pipelineKeys.state(projectId), queryFn: () => getPipelineState(projectId), retry: retryUnlessRefused });
}

/**
 * Reads the state of one block from the block states of its project. A canvas node uses it, so a change to another
 * block (a run tick, a reload that leaves this block as it was) does not render this node again.
 * @param projectId - The project.
 * @param blockId - The block (node id).
 * @returns The query; its data is the block's state, or `undefined` when the block has none.
 */
export function useBlockState(projectId: string, blockId: string) {
  return useQuery({
    queryKey: pipelineKeys.state(projectId),
    queryFn: () => getPipelineState(projectId),
    retry: retryUnlessRefused,
    select: (state: PipelineState): BlockStateEntry | undefined => state.blocks[blockId],
  });
}

/**
 * Checks a draft canvas without saving it; drafts may be invalid, so the answer lists the issues.
 * @param projectId - The project.
 * @returns The mutation; its variable is the document.
 */
export function useValidatePipeline(projectId: string) {
  return useMutation<PipelineCheck, Error, PipelineDocument>({ mutationFn: (document) => validatePipeline(projectId, document) });
}

/**
 * Puts a saved version in the cache as the latest and under its number, and refetches the list and the states (a
 * new version changes which blocks are stale).
 * @param client - The query client.
 * @param projectId - The project.
 * @param version - The saved version.
 */
export function cacheSavedPipelineVersion(client: QueryClient, projectId: string, version: PipelineVersion): void {
  client.setQueryData(pipelineKeys.version(projectId, null), version);
  client.setQueryData(pipelineKeys.version(projectId, version.number), version);
  client.setQueryData<Paged<PipelineVersionSummary>>(pipelineKeys.versions(projectId), (page) => {
    if (page === undefined || page.items.some((item) => item.number === version.number)) {
      return page;
    }
    const { id, project_id, number, content_hash, note, created_at } = version;
    return { ...page, items: [{ id, project_id, number, content_hash, note, created_at }, ...page.items], total: page.total + 1 };
  });
  void client.invalidateQueries({ queryKey: pipelineKeys.versions(projectId) });
  void client.invalidateQueries({ queryKey: pipelineKeys.state(projectId) });
}

/**
 * Saves the canvas of a project as a new version and caches the answer. A 409 `pipeline_version_conflict` (another
 * tab saved first) refetches the latest version and the list, so the canvas can offer to reload; the draft is kept.
 * @param projectId - The project.
 * @returns The mutation; its variable is the save body.
 */
export function useSavePipeline(projectId: string) {
  const client = useQueryClient();
  return useMutation<SavedPipelineVersion, Error, SavePipelineBody>({
    mutationKey: pipelineKeys.save(projectId),
    mutationFn: (body) => savePipelineVersion(projectId, body),
    onSuccess: (saved) => cacheSavedPipelineVersion(client, projectId, saved.version),
    onError: (error) => {
      if (pipelineConflict(error) !== null) {
        void client.invalidateQueries({ queryKey: pipelineKeys.version(projectId, null) });
        void client.invalidateQueries({ queryKey: pipelineKeys.versions(projectId) });
      }
    },
  });
}
