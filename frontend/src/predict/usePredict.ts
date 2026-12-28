import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isFinalStatus, type ActivityPage } from "../activity/activityApi";
import { listJobs, listTasks, type Job, type Task } from "../data/dataApi";
import type { Paged } from "../common/query/paging";
import { retryUnlessRefused } from "../common/query/paging";
import { workflowKeys } from "../inference-graph/useWorkflow";
import { getWorkflowVersion } from "../inference-graph/workflowApi";
import { listRuns, startPrediction, type PredictionRequest } from "./predictApi";

/** Runs per page of the list (screen spec §4.1). */
export const RUN_PAGE_SIZE = 25;

/** Tasks or jobs loaded per page of a scope select. */
export const OPTION_PAGE_SIZE = 50;

/** How often the runs list asks again while one of its runs is waiting or running, in milliseconds. */
export const RUNS_REFRESH_MS = 3000;

/** Query keys of the Predict screens. */
export const predictKeys = {
  /**
   * Key of every page of the runs of a project.
   * @param projectId - The project.
   * @returns The key.
   */
  runs: (projectId: string) => ["predict", "runs", projectId] as const,
  /**
   * Key of the task options of a project.
   * @param projectId - The project.
   * @returns The key.
   */
  tasks: (projectId: string) => ["predict", "tasks", projectId] as const,
  /**
   * Key of the job options of a task.
   * @param taskId - The task.
   * @returns The key.
   */
  jobs: (taskId: string) => ["predict", "jobs", taskId] as const,
};

/**
 * Tells whether a page of runs holds a run that still changes by itself.
 * @param page - The page, if loaded.
 * @returns True when a run is waiting or running.
 */
export function hasLiveRun(page: ActivityPage | undefined): boolean {
  return page?.items.some((run) => !isFinalStatus(run.status)) ?? false;
}

/**
 * Loads a page of the runs of a project; it refreshes itself while a run on screen is waiting or running.
 * @param projectId - The project.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @returns The query.
 */
export function useRunsPage(projectId: string, cursor: string | null) {
  return useQuery<ActivityPage>({
    queryKey: [...predictKeys.runs(projectId), cursor],
    queryFn: () => listRuns(projectId, cursor, RUN_PAGE_SIZE),
    placeholderData: keepPreviousData,
    retry: retryUnlessRefused,
    refetchInterval: (query) => (hasLiveRun(query.state.data) ? RUNS_REFRESH_MS : false),
  });
}

/**
 * Loads the tasks of a project page by page, for the task select.
 * @param projectId - The project.
 * @returns The infinite query.
 */
export function useTaskOptions(projectId: string) {
  return useInfiniteQuery({
    queryKey: predictKeys.tasks(projectId),
    queryFn: ({ pageParam }): Promise<Paged<Task>> => listTasks(projectId, pageParam, OPTION_PAGE_SIZE),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    retry: retryUnlessRefused,
  });
}

/**
 * Loads the jobs of a task page by page, for the job select; nothing is asked until a task is chosen.
 * @param taskId - The task, "" when none.
 * @returns The infinite query.
 */
export function useJobOptions(taskId: string) {
  return useInfiniteQuery({
    queryKey: predictKeys.jobs(taskId),
    queryFn: ({ pageParam }): Promise<Paged<Job>> => listJobs(taskId, {}, pageParam, OPTION_PAGE_SIZE),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    enabled: taskId !== "",
    retry: retryUnlessRefused,
  });
}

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

/**
 * Starts a prediction; the runs list is refreshed once the server accepted it.
 * @param projectId - The project.
 * @returns The mutation; its data is the waiting activity.
 */
export function useStartPrediction(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: PredictionRequest) => startPrediction(projectId, request),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: predictKeys.runs(projectId) }),
  });
}
