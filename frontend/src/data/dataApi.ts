import { API_PREFIX, apiRequest } from "../api/client";
import type { Activity } from "../activity/activityApi";

/** Where the data of a task came from (server `SourceKind`). */
export type SourceKind = "folder" | "upload" | "video";

/** Kind of an item (server `ItemKind`). */
export type ItemKind = "image" | "frame";

/** Stages of an annotation job, in order. */
export const JOB_STAGES = ["annotation", "validation", "accepted"] as const;

/** Stage of an annotation job. */
export type JobStage = (typeof JOB_STAGES)[number];

/** States of a job inside its stage. */
export const JOB_STATES = ["new", "in_progress", "completed", "rejected"] as const;

/** State of a job inside its stage. */
export type JobState = (typeof JOB_STATES)[number];

/** One page of any list endpoint (cursor pagination). */
export interface Paged<T> {
  items: T[];
  next_cursor: string | null;
  total: number;
  total_is_estimate: boolean;
}

/** A task: one batch of data brought in by one import. */
export interface Task {
  id: string;
  project_id: string;
  name: string;
  source_kind: SourceKind;
  job_size: number;
  item_count: number;
  job_count: number;
  jobs_accepted: number;
  created_at: string;
  updated_at: string;
}

/** An image or a video frame. */
export interface Item {
  id: string;
  task_id: string;
  kind: ItemKind;
  position: number;
  blob_hash: string;
  size_bytes: number;
  source_name: string;
  source_path: string | null;
  video_id: string | null;
  frame_index: number | null;
  timestamp_seconds: number | null;
}

/** An annotation job: a slice of a task. */
export interface Job {
  id: string;
  task_id: string;
  sequence: number;
  start_position: number;
  item_count: number;
  stage: JobStage;
  state: JobState;
  assignee: string | null;
  comments: { at: string; action: string; text: string }[];
  created_at: string;
  updated_at: string;
}

/** Filters of the job list; empty values are not sent. */
export interface JobFilters {
  stage?: JobStage;
  state?: JobState;
  assignee?: string;
  unassigned?: boolean;
}

/** Body of the import routes (import contract). */
export interface ImportRequest {
  path: string;
  name: string | null;
  job_size: number;
  recursive: boolean;
  target_fps: number;
  every_nth: number | null;
  max_frames: number | null;
  frame_format: "jpg" | "png";
  near_duplicate_distance: number;
}

/** Facts about a video source, from the preview. */
export interface VideoInfo {
  width: number;
  height: number;
  fps: number;
  duration_s: number;
  frame_count: number;
  rotation: number;
}

/** What an import would do, without doing it. */
export interface ImportPreview {
  kind: "folder" | "video";
  name: string;
  files: number;
  unsupported: number;
  video: VideoInfo | null;
  estimated_items: number;
  estimated_jobs: number;
  estimated_bytes: number;
  samples: string[];
  /** True when the estimate covers only part of the source (the server stopped counting). */
  truncated?: boolean;
}

/** Result of a finished `data.import` activity. */
export interface ImportResult {
  task_id: string;
  items: number;
  jobs: number;
  skipped: number;
  skipped_sample: { path: string; reason: string }[];
}

/**
 * Builds a query string from the parameters that have a value.
 * @param values - Parameter values; `undefined`, `null` and empty strings are left out.
 * @returns The query string, starting with "?" (empty when there is nothing).
 */
export function queryOf(values: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (value !== undefined && value !== null && value !== "" && value !== false) {
      search.set(name, String(value));
    }
  }
  const text = search.toString();
  return text === "" ? "" : `?${text}`;
}

/**
 * Lists one page of the tasks of a project, newest first.
 * @param projectId - The project.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @param limit - Page size.
 * @returns The page.
 */
export function listTasks(projectId: string, cursor: string | null, limit: number): Promise<Paged<Task>> {
  return apiRequest(`/projects/${encodeURIComponent(projectId)}/tasks${queryOf({ limit, cursor })}`);
}

/**
 * Reads one task.
 * @param taskId - The task.
 * @returns The task.
 */
export function getTask(taskId: string): Promise<Task> {
  return apiRequest(`/tasks/${encodeURIComponent(taskId)}`);
}

/**
 * Lists one page of the items of a task, by position.
 * @param taskId - The task.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @param limit - Page size.
 * @param jobId - Only the items of this job.
 * @returns The page.
 */
export function listItems(taskId: string, cursor: string | null, limit: number, jobId?: string): Promise<Paged<Item>> {
  return apiRequest(`/tasks/${encodeURIComponent(taskId)}/items${queryOf({ limit, cursor, job_id: jobId })}`);
}

/**
 * Lists one page of the jobs of a task.
 * @param taskId - The task.
 * @param filters - Stage, state and assignee filters.
 * @param cursor - Cursor of the page, `null` for the first one.
 * @param limit - Page size.
 * @returns The page.
 */
export function listJobs(taskId: string, filters: JobFilters, cursor: string | null, limit: number): Promise<Paged<Job>> {
  const query = queryOf({ limit, cursor, ...filters });
  return apiRequest(`/tasks/${encodeURIComponent(taskId)}/jobs${query}`);
}

/**
 * Asks what an import would do.
 * @param projectId - The project.
 * @param request - The import settings.
 * @returns Counts, estimates and samples.
 */
export function previewImport(projectId: string, request: ImportRequest): Promise<ImportPreview> {
  return apiRequest(`/projects/${encodeURIComponent(projectId)}/imports/preview`, { method: "POST" }, request);
}

/**
 * Starts an import.
 * @param projectId - The project.
 * @param request - The import settings.
 * @returns The waiting `data.import` activity.
 */
export function startImport(projectId: string, request: ImportRequest): Promise<Activity> {
  return apiRequest(`/projects/${encodeURIComponent(projectId)}/imports`, { method: "POST" }, request);
}

/**
 * Reads one activity.
 * @param activityId - The activity.
 * @returns The activity.
 */
export function getActivity(activityId: string): Promise<Activity> {
  return apiRequest(`/activities/${encodeURIComponent(activityId)}`);
}

/** Thumbnail sizes (longest side, pixels) the server accepts. */
export const THUMBNAIL_SIZES = [128, 256, 512] as const;

/** One of {@link THUMBNAIL_SIZES}. */
export type ThumbnailSize = (typeof THUMBNAIL_SIZES)[number];

/**
 * Tells where the full picture of an item comes from (a stored image, or the decoded frame of a video).
 * @param item - The item.
 * @returns The URL of the original image; it never changes for an item, so browsers keep it.
 */
export function itemImageUrl(item: Pick<Item, "id">): string {
  return `${API_PREFIX}/items/${encodeURIComponent(item.id)}/image`;
}

/**
 * Tells where a small picture of an item comes from, for tiles and pickers.
 * @param item - The item.
 * @param size - Longest side in pixels.
 * @returns The URL of the JPEG thumbnail.
 */
export function itemThumbnailUrl(item: Pick<Item, "id">, size: ThumbnailSize = 256): string {
  return `${itemImageUrl(item)}?size=${size}`;
}
