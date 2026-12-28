/**
 * TanStack Query hooks of the Last run panel (screen spec project-canvas §6.2): the run history of a block page by
 * page, its totals, the project's disk use and last pipeline run (§4.5), the dependents of a run and the removals of run files. Every removal
 * reloads the run rows, the disk use and the block states, since a deleted output turns its readers stale.
 */
import { useEffect, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { retryUnlessRefused } from "../common/query/paging";
import {
  getProjectStorage,
  isActiveRun,
  listAllBlockRuns,
  listBlockRuns,
  listRunDependents,
  removeRunFiles,
  runBytes,
  type RunFileAction,
  type RunRow,
} from "./runFilesApi";
import { listPipelineRuns, type PipelineRun } from "./pipelineRunApi";
import { pipelineKeys } from "./usePipeline";

/** Rows of one page of the run history (spec §6.2: cursor paged by 10). */
export const RUNS_PAGE_SIZE = 10;

/** Query keys of the run rows and run files, all below the project's pipeline key. */
export const runFileKeys = {
  /**
   * Key of everything the panel reads for a project.
   * @param projectId - The project.
   * @returns The key.
   */
  project: (projectId: string) => [...pipelineKeys.project(projectId), "runFiles"] as const,
  /**
   * Key of one page of the run history of a block.
   * @param projectId - The project.
   * @param blockId - The block.
   * @param cursor - The page cursor, or null for the first.
   * @returns The key.
   */
  page: (projectId: string, blockId: string, cursor: string | null) => [...runFileKeys.project(projectId), "page", blockId, cursor] as const,
  /**
   * Key of every run of a block (or of the project, for `*`).
   * @param projectId - The project.
   * @param blockId - The block, or `*`.
   * @returns The key.
   */
  all: (projectId: string, blockId: string) => [...runFileKeys.project(projectId), "all", blockId] as const,
  /**
   * Key of the disk use of a project.
   * @param projectId - The project.
   * @returns The key.
   */
  storage: (projectId: string) => [...runFileKeys.project(projectId), "storage"] as const,
  /**
   * Key of the last pipeline run of a project.
   * @param projectId - The project.
   * @returns The key.
   */
  lastPipelineRun: (projectId: string) => [...runFileKeys.project(projectId), "lastPipelineRun"] as const,
  /**
   * Key of the dependents of a run.
   * @param projectId - The project.
   * @param runId - The run.
   * @returns The key.
   */
  dependents: (projectId: string, runId: string) => [...runFileKeys.project(projectId), "dependents", runId] as const,
};

/** What every run of a block takes, and the runs whose temporary files can be cleared now. */
export interface RunTotals {
  bytes: number;
  /** Temporary files of the finished runs. */
  clearableBytes: number;
  clearable: RunRow[];
}

/**
 * Adds up the runs of a block.
 * @param runs - The runs.
 * @returns The totals; an active run is never clearable.
 */
export function runTotals(runs: readonly RunRow[]): RunTotals {
  const clearable = runs.filter((run) => run.bytes_tmp > 0 && !isActiveRun(run));
  return {
    bytes: runs.reduce((sum, run) => sum + runBytes(run), 0),
    clearableBytes: clearable.reduce((sum, run) => sum + run.bytes_tmp, 0),
    clearable,
  };
}

/**
 * Reads one page of the run history of a block, keeping the previous rows on screen while the next page loads.
 * @param projectId - The project.
 * @param blockId - The block.
 * @param cursor - The page cursor, or null for the first.
 * @returns The query of the page.
 */
export function useBlockRunsPage(projectId: string, blockId: string, cursor: string | null) {
  return useQuery({
    queryKey: runFileKeys.page(projectId, blockId, cursor),
    queryFn: () => listBlockRuns(projectId, blockId, cursor, RUNS_PAGE_SIZE),
    placeholderData: keepPreviousData,
    retry: retryUnlessRefused,
  });
}

/**
 * Reads every run of a block, or of the project, and adds them up.
 * @param projectId - The project.
 * @param blockId - The block, or undefined for every block.
 * @param enabled - Whether to read them now.
 * @returns The query of the totals.
 */
export function useRunTotals(projectId: string, blockId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: runFileKeys.all(projectId, blockId ?? "*"),
    queryFn: () => listAllBlockRuns(projectId, blockId),
    select: runTotals,
    enabled,
    retry: retryUnlessRefused,
  });
}

/**
 * Reads what the project's runs and items take on disk.
 * @param projectId - The project.
 * @returns The query.
 */
export function useProjectStorage(projectId: string) {
  return useQuery({ queryKey: runFileKeys.storage(projectId), queryFn: () => getProjectStorage(projectId), retry: retryUnlessRefused });
}

/**
 * Reads the newest pipeline run of a project; it is read again with the disk use when a block run starts or ends.
 * @param projectId - The project.
 * @returns The query; its data is the run, or null before the first pipeline run.
 */
export function useLastPipelineRun(projectId: string) {
  return useQuery({
    queryKey: runFileKeys.lastPipelineRun(projectId),
    queryFn: async (): Promise<PipelineRun | null> => (await listPipelineRuns(projectId, 1)).items[0] ?? null,
    retry: retryUnlessRefused,
  });
}

/**
 * Reads the block runs that read a run, fresh each time a delete dialog opens.
 * @param projectId - The project.
 * @param runId - The run, or null while no dialog is open.
 * @returns The query.
 */
export function useRunDependents(projectId: string, runId: string | null) {
  return useQuery({
    queryKey: runFileKeys.dependents(projectId, runId ?? ""),
    queryFn: () => listRunDependents(projectId, runId ?? ""),
    enabled: runId !== null,
    staleTime: 0,
    gcTime: 0,
    retry: retryUnlessRefused,
  });
}

/**
 * Reloads what a removal changed: the run rows, the disk use and the block states.
 * @param client - The query client.
 * @param projectId - The project.
 * @returns A promise settled once the reads are marked.
 */
function reloadAfterRemoval(client: QueryClient, projectId: string): Promise<unknown> {
  return Promise.all([
    client.invalidateQueries({ queryKey: runFileKeys.project(projectId) }),
    client.invalidateQueries({ queryKey: pipelineKeys.state(projectId) }),
  ]);
}

/** What one removal sends. */
export interface RunFileRemoval {
  run: RunRow;
  action: RunFileAction;
}

/**
 * Clears the temporary files of a run, or deletes its output or input files.
 * @param projectId - The project.
 * @returns The mutation; its result is the run with its new sizes.
 */
export function useRunFileAction(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ run, action }: RunFileRemoval) => removeRunFiles(projectId, run.id, action),
    onSettled: () => reloadAfterRemoval(client, projectId),
  });
}

/**
 * Clears the temporary files of several finished runs, one after the other.
 * @param projectId - The project.
 * @returns The mutation; its result is the number of bytes freed.
 */
export function useClearAllTemporary(projectId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (runs: readonly RunRow[]) => {
      let freed = 0;
      for (const run of runs) {
        const after = await removeRunFiles(projectId, run.id, "clear-tmp");
        freed += run.bytes_tmp - after.bytes_tmp;
      }
      return freed;
    },
    onSettled: () => reloadAfterRemoval(client, projectId),
  });
}

/**
 * Reloads the run rows of a project when the state of a block changes (a run starts, ends or loses its output), so
 * the history follows the live events the block states already follow. The first known state reloads nothing.
 * @param projectId - The project.
 * @param signature - A text that changes with the block state, or undefined while the state is not known.
 */
export function useRunsFollowState(projectId: string, signature: string | undefined): void {
  const client = useQueryClient();
  const last = useRef(signature);
  useEffect(() => {
    if (signature === undefined || last.current === signature) {
      return;
    }
    const known = last.current !== undefined;
    last.current = signature;
    if (known) {
      void client.invalidateQueries({ queryKey: runFileKeys.project(projectId) });
    }
  }, [client, projectId, signature]);
}

/** A cursor pager kept in memory: the panel's history is not in the URL (13 §7.4 lists the canvas parameters). */
export interface RunPager {
  cursor: string | null;
  /** Rows before the page on screen, to number its runs. */
  offset: number;
  hasPrevious: boolean;
  next: (cursor: string, rows: number) => void;
  previous: () => void;
}

/**
 * Keeps the cursors of the pages already seen, so Previous goes back without a cursor from the server.
 * @returns The pager, on the first page.
 */
export function useRunPager(): RunPager {
  const [pages, setPages] = useState<{ cursor: string | null; offset: number }[]>([{ cursor: null, offset: 0 }]);
  const top = pages[pages.length - 1] ?? { cursor: null, offset: 0 };
  return {
    cursor: top.cursor,
    offset: top.offset,
    hasPrevious: pages.length > 1,
    next: (cursor, rows) => setPages([...pages, { cursor, offset: top.offset + rows }]),
    previous: () => setPages(pages.slice(0, -1)),
  };
}
