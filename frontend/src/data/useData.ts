import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Activity } from "../activity/activityApi";
import {
  getActivity,
  getTask,
  listItems,
  listJobs,
  listTasks,
  previewImport,
  startImport,
  type ImportPreview,
  type ImportRequest,
  type Item,
  type Job,
  type JobFilters,
  type JobStage,
  type Paged,
  type Task,
} from "./dataApi";

/** Tasks per page. */
export const TASK_PAGE_SIZE = 12;

/** Items per page of the grid. */
export const ITEM_PAGE_SIZE = 24;

/** Jobs per page. */
export const JOB_PAGE_SIZE = 20;

/** Query keys of the Data screens; invalidating `tasks(pid)` refreshes the list of a project. */
export const dataKeys = {
  all: ["data"] as const,
  /**
   * Key of the task lists of a project.
   * @param projectId - The project.
   * @returns The key.
   */
  tasks: (projectId: string) => ["data", "tasks", projectId] as const,
  /**
   * Key of one task.
   * @param taskId - The task.
   * @returns The key.
   */
  task: (taskId: string) => ["data", "task", taskId] as const,
  /**
   * Key of an activity followed by the import screen.
   * @param activityId - The activity.
   * @returns The key.
   */
  activity: (activityId: string) => ["data", "activity", activityId] as const,
};

/** Statuses after which an activity does not change any more. */
const FINAL_STATUSES: readonly Activity["status"][] = ["done", "failed", "cancelled"];

/**
 * Tells whether an activity has finished for good (an interrupted one can still be resumed).
 * @param activity - The activity, if loaded.
 * @returns True when it is done, failed or cancelled.
 */
export function isFinal(activity: Activity | undefined): boolean {
  return activity !== undefined && FINAL_STATUSES.includes(activity.status);
}

/**
 * Loads the page of the tasks of a project at a cursor; the previous page stays while the next one loads.
 * @param projectId - The project.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @returns The query.
 */
export function useTasksPage(projectId: string, cursor: string | null) {
  return useQuery<Paged<Task>>({
    queryKey: [...dataKeys.tasks(projectId), "page", cursor],
    queryFn: () => listTasks(projectId, cursor, TASK_PAGE_SIZE),
    placeholderData: keepPreviousData,
  });
}

/**
 * Counts the jobs of a task, optionally of one stage, with a one-item request that only reads the total.
 * @param taskId - The task.
 * @param stage - Only the jobs in this stage.
 * @returns The query; its data is the count.
 */
export function useJobCount(taskId: string, stage?: JobStage) {
  return useQuery<number>({
    queryKey: ["data", "job-count", taskId, stage ?? "all"],
    queryFn: async () => (await listJobs(taskId, stage === undefined ? {} : { stage }, null, 1)).total,
  });
}

/**
 * Loads one task.
 * @param taskId - The task.
 * @returns The query.
 */
export function useTask(taskId: string) {
  return useQuery<Task>({ queryKey: dataKeys.task(taskId), queryFn: () => getTask(taskId) });
}

/**
 * Loads the page of the items of a task at a cursor.
 * @param taskId - The task.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @param jobId - Only the items of this job.
 * @returns The query.
 */
export function useItemsPage(taskId: string, cursor: string | null, jobId: string | undefined) {
  return useQuery<Paged<Item>>({
    queryKey: ["data", "items", taskId, jobId ?? null, cursor],
    queryFn: () => listItems(taskId, cursor, ITEM_PAGE_SIZE, jobId),
    placeholderData: keepPreviousData,
  });
}

/**
 * Loads the page of the jobs of a task at a cursor.
 * @param taskId - The task.
 * @param filters - Stage, state and assignee filters.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @returns The query.
 */
export function useJobsPage(taskId: string, filters: JobFilters, cursor: string | null) {
  return useQuery<Paged<Job>>({
    queryKey: ["data", "jobs", taskId, filters, cursor],
    queryFn: () => listJobs(taskId, filters, cursor, JOB_PAGE_SIZE),
    placeholderData: keepPreviousData,
  });
}

/**
 * Previews an import with the given settings; runs again whenever they change and never retries a refusal.
 * @param projectId - The project.
 * @param request - The import settings.
 * @returns The query.
 */
export function useImportPreview(projectId: string, request: ImportRequest) {
  return useQuery<ImportPreview>({
    queryKey: ["data", "preview", projectId, request],
    queryFn: () => previewImport(projectId, request),
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
}

/**
 * Starts an import.
 * @param projectId - The project.
 * @returns The mutation; its data is the waiting activity.
 */
export function useStartImport(projectId: string) {
  return useMutation({ mutationFn: (request: ImportRequest) => startImport(projectId, request) });
}

/**
 * Follows an import activity by asking for it every second until it has finished; the task list of the project is
 * refreshed when it is done.
 * @param projectId - The project.
 * @param activityId - The activity.
 * @returns The query.
 */
export function useImportActivity(projectId: string, activityId: string) {
  const queryClient = useQueryClient();
  return useQuery<Activity>({
    queryKey: dataKeys.activity(activityId),
    queryFn: async () => {
      const activity = await getActivity(activityId);
      if (activity.status === "done") {
        await queryClient.invalidateQueries({ queryKey: dataKeys.tasks(projectId) });
      }
      return activity;
    },
    refetchInterval: (query) => (isFinal(query.state.data) ? false : 1000),
    staleTime: 0,
  });
}
