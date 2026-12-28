/**
 * The tasks an Import block created (stage-data.md §5.1): every run of the block lists its tasks in `outputs.task_ids`
 * (13-slice1-contracts §5.1), so the Tasks and Images tabs read the block's runs and then each task. A task removed
 * since is left out. The reads follow the block's state, so a finished import shows its task at once.
 */
import { useEffect, useRef } from "react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client";
import { retryUnlessRefused } from "../../common/query/paging";
import { getTask, type Task } from "../../data/dataApi";
import { dataKeys } from "../../data/useData";
import type { BlockStateEntry } from "../../pipeline/pipelineStateApi";
import { listAllBlockRuns, type RunRow } from "../../pipeline/runFilesApi";
import { runFileKeys } from "../../pipeline/useBlockRuns";
import { useBlockState } from "../../pipeline/usePipeline";

/** The output of an Import run that lists its tasks. */
export const TASK_IDS_OUTPUT = "task_ids";

/**
 * Collects the tasks the runs created, newest run first, each task once.
 * @param runs - The block's runs, newest first.
 * @returns The task ids.
 */
export function taskIdsOf(runs: readonly RunRow[]): string[] {
  const ids = runs.flatMap((run) => {
    const value = run.outputs?.[TASK_IDS_OUTPUT];
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string") : [];
  });
  return [...new Set(ids)];
}

/**
 * A text that changes whenever the block starts, finishes or loses a run.
 * @param entry - The block's state.
 * @returns The text, or undefined while the state is not known.
 */
export function stateSignature(entry: BlockStateEntry | undefined): string | undefined {
  return entry === undefined ? undefined : `${entry.state}|${entry.last_run?.id ?? ""}|${entry.active_run_id ?? ""}`;
}

/** The tasks of a block: loading, failed (with a retry), or ready. */
export type BlockTasks =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "ready"; tasks: Task[] };

/**
 * Reloads the block's runs and the tasks when its state changes; the first known state reloads nothing.
 * @param projectId - The project.
 * @param signature - The text of {@link stateSignature}.
 */
function useFollowState(projectId: string, signature: string | undefined): void {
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
      void client.invalidateQueries({ queryKey: dataKeys.all });
    }
  }, [client, projectId, signature]);
}

/**
 * Reads the tasks an Import block created.
 * @param projectId - The project.
 * @param blockId - The Import block.
 * @returns The tasks, newest run first.
 */
export function useBlockTasks(projectId: string, blockId: string): BlockTasks {
  const entry = useBlockState(projectId, blockId).data;
  useFollowState(projectId, stateSignature(entry));
  const runs = useQuery({
    queryKey: [...runFileKeys.all(projectId, blockId), "tasks"],
    queryFn: () => listAllBlockRuns(projectId, blockId),
    select: taskIdsOf,
    retry: retryUnlessRefused,
  });
  const ids = runs.data ?? [];
  const tasks = useQueries({
    queries: ids.map((id) => ({ queryKey: dataKeys.task(id), queryFn: () => getTask(id), retry: retryUnlessRefused })),
  });
  if (runs.isError) {
    return { status: "error", retry: () => void runs.refetch() };
  }
  const failed = tasks.find((task) => task.isError && !(task.error instanceof ApiError && task.error.status === 404));
  if (failed !== undefined) {
    return { status: "error", retry: () => void failed.refetch() };
  }
  if (runs.data === undefined || tasks.some((task) => task.isPending)) {
    return { status: "loading" };
  }
  return { status: "ready", tasks: tasks.flatMap((task) => (task.data !== undefined && task.data.project_id === projectId ? [task.data] : [])) };
}
