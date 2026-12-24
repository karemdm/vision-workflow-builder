import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { isFinalStatus, type Activity } from "../activity/activityApi";
import { ApiError } from "../api/client";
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

/**
 * Retry policy of the data queries: one retry, except for answers the server will not change (4xx, such as a stale
 * cursor or a missing task).
 * @param count - Retries so far.
 * @param error - The error of the last attempt.
 * @returns True to try again.
 */
export function retryUnlessRefused(count: number, error: unknown): boolean {
  const refused = error instanceof ApiError && error.status >= 400 && error.status < 500;
  return !refused && count < 1;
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
    retry: retryUnlessRefused,
  });
}

/**
 * Loads one task.
 * @param taskId - The task.
 * @returns The query.
 */
export function useTask(taskId: string) {
  return useQuery<Task>({ queryKey: dataKeys.task(taskId), queryFn: () => getTask(taskId), retry: retryUnlessRefused });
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
    retry: retryUnlessRefused,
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
    retry: retryUnlessRefused,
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

/** Kind of the activities the import screen follows. */
const IMPORT_KIND = "data.import";

/**
 * Reads an activity and refuses one that is not an import of this project, as if it did not exist.
 * @param projectId - The project the import must belong to.
 * @param activityId - The activity.
 * @returns The activity.
 */
async function readImportActivity(projectId: string, activityId: string): Promise<Activity> {
  const activity = await getActivity(activityId);
  if (activity.kind !== IMPORT_KIND || activity.project_id !== projectId) {
    throw new ApiError(404, "activity_not_found", "Not an import of this project");
  }
  return activity;
}

/**
 * Follows an import activity by asking for it every second until it is final (done, failed, cancelled or
 * interrupted) or cannot be read; the task list of the project is refreshed when it is done. An activity that is not
 * an import of the project is reported as not found.
 * @param projectId - The project.
 * @param activityId - The activity, or `null` to follow nothing.
 * @returns The query.
 */
export function useImportActivity(projectId: string, activityId: string | null) {
  const queryClient = useQueryClient();
  return useQuery<Activity>({
    queryKey: dataKeys.activity(activityId ?? ""),
    enabled: activityId !== null,
    queryFn: async () => {
      const activity = await readImportActivity(projectId, activityId ?? "");
      if (activity.status === "done") {
        await queryClient.invalidateQueries({ queryKey: dataKeys.tasks(projectId) });
      }
      return activity;
    },
    retry: retryUnlessRefused,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return query.state.status === "error" || (status !== undefined && isFinalStatus(status)) ? false : 1000;
    },
    staleTime: 0,
  });
}
