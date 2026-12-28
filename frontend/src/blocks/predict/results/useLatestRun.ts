import type { Paged } from "../../../common/query/paging";
import { isActiveRun, type RunRow } from "../../../pipeline/runFilesApi";
import { runNumber } from "../../../pipeline/runText";
import { useBlockRunsPage, useRunsFollowState } from "../../../pipeline/useBlockRuns";
import { useBlockState } from "../../../pipeline/usePipeline";

/**
 * The run the Results tab opens (stage-predict §4.3, "Results of the latest run"): loading, failed (with a retry),
 * never run, waiting for its activity, its output deleted (with its number in the block's history) or ready with the
 * `workflow.run` activity whose results it shows.
 */
export type LatestRun =
  | { status: "loading" }
  | { status: "error"; retry: () => void }
  | { status: "none" }
  | { status: "waiting" }
  | { status: "removed"; number: number | null }
  | { status: "ready"; activityId: string };

/**
 * Picks the run to show from the newest page of a block's runs: the newest one, or, when the newest ended before it
 * got an activity (a refusal), the newest one that has results.
 * @param page - The newest runs of the block, newest first.
 * @returns The run to show.
 */
export function latestRunOf(page: Paged<RunRow>): LatestRun {
  const newest = page.items[0];
  if (newest === undefined) {
    return { status: "none" };
  }
  if (newest.activity_id === null && isActiveRun(newest)) {
    return { status: "waiting" };
  }
  const position = page.items.findIndex((run) => run.activity_id !== null);
  const shown = page.items[position];
  if (shown?.activity_id == null) {
    return { status: "none" };
  }
  if (shown.state === "output_removed") {
    return { status: "removed", number: runNumber(page.total, page.total_is_estimate, position) };
  }
  return { status: "ready", activityId: shown.activity_id };
}

/**
 * Finds the run the Results tab of a Predict block opens, read again whenever the block's state changes (a run
 * starts, ends or loses its output), so a new run replaces the one on screen.
 * @param projectId - The project.
 * @param blockId - The Predict block.
 * @returns The run to show.
 */
export function useLatestRun(projectId: string, blockId: string): LatestRun {
  const entry = useBlockState(projectId, blockId).data;
  useRunsFollowState(projectId, entry === undefined ? undefined : `${entry.state}|${entry.last_run?.id ?? ""}|${entry.active_run_id ?? ""}`);
  const page = useBlockRunsPage(projectId, blockId, null);
  if (page.data !== undefined) {
    return latestRunOf(page.data);
  }
  return page.isError ? { status: "error", retry: () => void page.refetch() } : { status: "loading" };
}
