/**
 * Stop of a pipeline run or of one block run (screen spec project-canvas §7.4, contract 13 §7.1
 * `POST …/pipeline/runs/{run_id}/cancel` and `POST …/block-runs/{block_run_id}/cancel`): sends the stop, says that the
 * run is stopping and refreshes the block states. The stop is applied at once to the block runs waiting to start;
 * running ones end when their activity does, which the live events then show.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast } from "../common/ui/ToastContext";
import { stopPipelineRun } from "./pipelineRunApi";
import { stopBlockRun } from "./runFilesApi";
import { pipelineKeys } from "./usePipeline";

/** What a stop ends: the whole pipeline run, or one block run. */
export type StopScope = "pipeline" | "block";

/** The call and the toast of each scope. */
const SCOPES: Record<StopScope, { send: (projectId: string, runId: string) => Promise<unknown>; stopping: string }> = {
  pipeline: { send: stopPipelineRun, stopping: "canvas.stop.stopping" },
  block: { send: stopBlockRun, stopping: "canvas.stopBlock.stopping" },
};

/** The Stop action of a project's pipeline run or block run. */
export interface StopRun {
  /** Stops a run, then calls `onDone`. */
  stop: (runId: string, onDone: () => void) => void;
  /** Whether a stop is being sent. */
  busy: boolean;
  /** Why the last stop failed, or null. */
  failure: Error | null;
  /** Forgets that failure. */
  reset: () => void;
}

/**
 * Drives Stop for a project's pipeline run or one of its block runs.
 * @param projectId - The project.
 * @param scope - Whether the run ids are pipeline runs (the default) or block runs.
 * @returns The action, whether it is being sent, and the last failure.
 */
export function useStopRun(projectId: string, scope: StopScope = "pipeline"): StopRun {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const client = useQueryClient();
  const { send, stopping } = SCOPES[scope];
  const mutation = useMutation<unknown, Error, { runId: string; onDone: () => void }>({
    mutationFn: ({ runId }) => send(projectId, runId),
    onSuccess: (_run, { onDone }) => {
      showToast(t(stopping), "info");
      onDone();
    },
    onSettled: () => void client.invalidateQueries({ queryKey: pipelineKeys.state(projectId) }),
  });
  const { mutate, isPending, error, reset } = mutation;
  return {
    stop: (runId, onDone) => {
      if (!isPending) {
        mutate({ runId, onDone });
      }
    },
    busy: isPending,
    failure: error,
    reset,
  };
}
