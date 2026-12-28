/**
 * Stop of a pipeline run (screen spec project-canvas §7.4, contract 13 §7.1 `POST …/pipeline/runs/{run_id}/cancel`):
 * sends the stop, says that the run is stopping and refreshes the block states. The stop is applied at once to the
 * block runs waiting to start; running ones end when their activity does, which the live events then show.
 */
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { useToast } from "../common/ui/ToastContext";
import { stopPipelineRun, type PipelineRun } from "./pipelineRunApi";
import { pipelineKeys } from "./usePipeline";

/** The Stop action of a project's pipeline run. */
export interface StopRun {
  /** Stops a pipeline run, then calls `onDone`. */
  stop: (runId: string, onDone: () => void) => void;
  /** Whether a stop is being sent. */
  busy: boolean;
  /** Why the last stop failed, or null. */
  failure: Error | null;
  /** Forgets that failure. */
  reset: () => void;
}

/**
 * Drives Stop for a project's pipeline run.
 * @param projectId - The project.
 * @returns The action, whether it is being sent, and the last failure.
 */
export function useStopRun(projectId: string): StopRun {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const client = useQueryClient();
  const mutation = useMutation<PipelineRun, Error, { runId: string; onDone: () => void }>({
    mutationFn: ({ runId }) => stopPipelineRun(projectId, runId),
    onSuccess: (_run, { onDone }) => {
      showToast(t("canvas.stop.stopping"), "info");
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
