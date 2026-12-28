import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { retryUnlessRefused, type Paged } from "../common/query/paging";
import {
  getTask,
  listItems,
  listJobs,
  listTasks,
  previewImport,
  type ImportPreview,
  type ImportRequest,
  type Item,
  type Job,
  type JobFilters,
  type Task,
} from "./dataApi";

/** Tasks per page. */
export const TASK_PAGE_SIZE = 12;

/** Items per page of the grid. */
export const ITEM_PAGE_SIZE = 24;

/** Jobs per page. */
export const JOB_PAGE_SIZE = 20;

/** Tasks offered by a task picker (the Images tab, an import into an existing task): the newest ones. */
export const TASK_CHOICES = 100;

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
};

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
 * @param enabled - Whether to load it (false waits, such as when the task is already known).
 * @returns The query.
 */
export function useTask(taskId: string, enabled = true) {
  return useQuery<Task>({ queryKey: dataKeys.task(taskId), queryFn: () => getTask(taskId), retry: retryUnlessRefused, enabled });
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
 * Loads the newest tasks of the project, for a task picker (one request of {@link TASK_CHOICES} tasks).
 * @param projectId - The project.
 * @returns The query.
 */
export function useTaskChoices(projectId: string) {
  return useQuery<Paged<Task>>({
    queryKey: [...dataKeys.tasks(projectId), "choices"],
    queryFn: () => listTasks(projectId, null, TASK_CHOICES),
    retry: retryUnlessRefused,
  });
}
