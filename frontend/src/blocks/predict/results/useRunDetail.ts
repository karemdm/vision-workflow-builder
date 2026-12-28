import { useEffect, useRef } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { onActivityEvent } from "../../../activity/activityEventBus";
import { isFinalStatus, type Activity } from "../../../activity/activityApi";
import { useActivityAction, type ActivityAction } from "../../../activity/useActivities";
import type { Paged } from "../../../common/query/paging";
import { retryUnlessRefused } from "../../../common/query/paging";
import { getItemResult, getRun, getRunSummary, listResults, type ItemResult, type ResultFilters, type ResultRow, type RunSummary } from "./runResultsApi";
import { pipelineKeys } from "../../../pipeline/usePipeline";

/** Shortest time between two refreshes of a run that the server events asked for (screen spec §5.2), in ms. */
export const LIVE_REFRESH_MS = 2000;

/** Safety refresh of a live run when the server events stop arriving (lost stream, no `EventSource`), in ms. */
export const SAFETY_REFRESH_MS = 15_000;

/** Query keys of the run detail; invalidating `all` refreshes the run, its summary and every results page. */
export const runKeys = {
  /**
   * Key of everything about one run.
   * @param runId - The run.
   * @returns The key.
   */
  all: (runId: string) => ["predict", "run", runId] as const,
  /**
   * Key of the activity of a run.
   * @param runId - The run.
   * @returns The key.
   */
  activity: (runId: string) => [...runKeys.all(runId), "activity"] as const,
  /**
   * Key of the counts of a run.
   * @param runId - The run.
   * @returns The key.
   */
  summary: (runId: string) => [...runKeys.all(runId), "summary"] as const,
  /**
   * Key of one results page.
   * @param runId - The run.
   * @param filters - The filters.
   * @param cursor - The cursor.
   * @returns The key.
   */
  results: (runId: string, filters: ResultFilters, cursor: string | null) =>
    [...runKeys.all(runId), "results", filters.status ?? "", filters.classId ?? "", cursor] as const,
  /**
   * Key of the result of one item.
   * @param runId - The run.
   * @param itemId - The item.
   * @returns The key.
   */
  item: (runId: string, itemId: string) => [...runKeys.all(runId), "item", itemId] as const,
};

/**
 * Loads the activity of a run; an activity that is not a prediction of the project is reported as not found. While
 * the run still changes by itself it is also read again now and then, in case the server events stop arriving.
 * @param projectId - The project.
 * @param runId - The run.
 * @returns The query.
 */
export function useRun(projectId: string, runId: string) {
  return useQuery<Activity>({
    queryKey: runKeys.activity(runId),
    queryFn: () => getRun(projectId, runId),
    retry: retryUnlessRefused,
    staleTime: 0,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status !== undefined && !isFinalStatus(status) ? SAFETY_REFRESH_MS : false;
    },
  });
}

/**
 * Loads the counts of a run, once the run is known.
 * @param runId - The run.
 * @param enabled - Whether the run was found.
 * @returns The query.
 */
export function useRunSummary(runId: string, enabled: boolean) {
  return useQuery<RunSummary>({
    queryKey: runKeys.summary(runId),
    queryFn: () => getRunSummary(runId),
    enabled,
    retry: retryUnlessRefused,
    staleTime: 0,
  });
}

/**
 * Loads one page of the results of a run; the tiles on screen stay while the page refreshes, so they change in place.
 * @param runId - The run.
 * @param filters - Status and class filters.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @param enabled - Whether the run was found.
 * @returns The query.
 */
export function useRunResults(runId: string, filters: ResultFilters, cursor: string | null, enabled: boolean) {
  return useQuery<Paged<ResultRow>>({
    queryKey: runKeys.results(runId, filters, cursor),
    queryFn: () => listResults(runId, filters, cursor),
    enabled,
    placeholderData: keepPreviousData,
    retry: retryUnlessRefused,
    staleTime: 0,
  });
}

/**
 * Loads the result of the item open in the viewer; the drawing stays while a live refresh reads it again.
 * @param runId - The run.
 * @param itemId - The item, or null when none is open.
 * @returns The query.
 */
export function useItemResult(runId: string, itemId: string | null) {
  return useQuery<ItemResult>({
    queryKey: runKeys.item(runId, itemId ?? ""),
    queryFn: () => getItemResult(runId, itemId ?? ""),
    enabled: itemId !== null,
    retry: retryUnlessRefused,
    staleTime: 0,
  });
}

/**
 * Keeps a run current from the activity events of the live bus: an event about the run (progress, a finished item, a change of
 * state) or a resync marks it changed, and the run, its counts and the open results page are read again at most once
 * every {@link LIVE_REFRESH_MS}.
 * @param runId - The run.
 */
export function useRunLive(runId: string): void {
  const queryClient = useQueryClient();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const stop = onActivityEvent(runId, () => {
      if (timer.current !== null) {
        return;
      }
      timer.current = setTimeout(() => {
        timer.current = null;
        void queryClient.invalidateQueries({ queryKey: runKeys.all(runId) });
      }, LIVE_REFRESH_MS);
    });
    return () => {
      stop();
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [queryClient, runId]);
}

/**
 * Cancels, resumes or discards a run with the actions of the Activity drawer (same requests, same error toast);
 * the run and the project's block states and runs are read again afterwards.
 * @param projectId - The project.
 * @param runId - The run.
 * @returns The send function and whether an action is on its way.
 */
export function useRunAction(projectId: string, runId: string) {
  const queryClient = useQueryClient();
  const mutation = useActivityAction();
  /**
   * Sends one action.
   * @param action - The action.
   * @param onSuccess - Called with the updated activity once the server accepted it.
   */
  const send = (action: ActivityAction, onSuccess?: (updated: Activity) => void): void => {
    mutation.mutate(action, {
      onSuccess,
      onSettled: () => {
        void queryClient.invalidateQueries({ queryKey: runKeys.all(runId) });
        void queryClient.invalidateQueries({ queryKey: pipelineKeys.project(projectId) });
      },
    });
  };
  return { send, busy: mutation.isPending };
}
