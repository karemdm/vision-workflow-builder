import { apiRequest } from "../api/client";
import type { Paged } from "../common/query/paging";
import type { Project } from "./projectsApi";

/** What goes with a project moved to the trash (server `DeleteImpactResponse`). */
export interface DeleteImpact {
  tasks: number;
  items: number;
  runs: number;
  /** Bytes a delete for good frees. */
  bytes: number;
  /** Activities of the project queued or running now. */
  active_activities: number;
}

/**
 * Builds the path of a project's trash route.
 * @param id - Project id.
 * @param action - The trailing segment.
 * @returns The path below the API prefix.
 */
function trashPath(id: string, action: string): string {
  return `/projects/${encodeURIComponent(id)}/${action}`;
}

/**
 * Reads what moving a project to the trash takes with it.
 * @param id - Project id.
 * @returns Counts, size and the activities running now.
 */
export function getDeleteImpact(id: string): Promise<DeleteImpact> {
  return apiRequest<DeleteImpact>(trashPath(id, "delete-impact"));
}

/**
 * Moves a project to the trash; the server refuses with `activity_running` while one of its activities runs.
 * @param id - Project id.
 * @returns The project.
 */
export function moveProjectToTrash(id: string): Promise<Project> {
  return apiRequest<Project>(trashPath(id, "trash"), { method: "POST" });
}

/**
 * Brings a project back from the trash under its own name, or under a new one.
 * @param id - Project id.
 * @param name - The new name, when the person chose one after a `project_name_taken` refusal.
 * @returns The project.
 */
export function restoreProject(id: string, name?: string): Promise<Project> {
  return apiRequest<Project>(trashPath(id, "restore"), { method: "POST" }, name === undefined ? undefined : { name });
}

/** A project in the trash (server `TrashedProjectResponse`). */
export interface TrashedProject {
  id: string;
  name: string;
  description: string | null;
  /** True when it was archived before it went to the trash. */
  archived: boolean;
  /** When it moved to the trash (ISO time). */
  deleted_at: string;
  /** Bytes a delete for good frees. */
  bytes: number;
}

/** One page of the trash, the last moved first. */
export type TrashPage = Paged<TrashedProject>;

/** Projects per page of the Trash (12 section 4: server lists page by 50). */
export const TRASH_PAGE_SIZE = 50;

/** Largest page the server serves, used to add up the whole trash in few calls. */
const TRASH_MAX_PAGE = 500;

/**
 * Lists one page of the trash with the size of each project.
 * @param cursor - Cursor of the page, null for the first one.
 * @param limit - Page size.
 * @returns The page.
 */
export function listTrash(cursor: string | null, limit: number = TRASH_PAGE_SIZE): Promise<TrashPage> {
  const search = new URLSearchParams({ limit: String(limit) });
  if (cursor !== null) {
    search.set("cursor", cursor);
  }
  return apiRequest<TrashPage>(`/trash?${search.toString()}`);
}

/** How much the trash holds. */
export interface TrashTotals {
  count: number;
  /** Bytes an Empty the trash frees. */
  bytes: number;
}

/**
 * Adds up the whole trash: the server sends sizes per project only, so this walks every page.
 * @returns The number of projects and the bytes that emptying frees.
 */
export async function getTrashTotals(): Promise<TrashTotals> {
  const totals = { count: 0, bytes: 0 };
  let cursor: string | null = null;
  do {
    const page: TrashPage = await listTrash(cursor, TRASH_MAX_PAGE);
    totals.count += page.items.length;
    totals.bytes += page.items.reduce((sum, item) => sum + item.bytes, 0);
    cursor = page.next_cursor;
  } while (cursor !== null);
  return totals;
}

/**
 * Deletes a project of the trash for good; refused with `activity_running` while any activity runs.
 * @param id - Project id.
 * @returns Nothing (204).
 */
export function deleteProjectForGood(id: string): Promise<undefined> {
  return apiRequest<undefined>(`/projects/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/**
 * Deletes every project of the trash for good; refused with `activity_running` while any activity runs.
 * @returns Nothing (204).
 */
export function emptyTrash(): Promise<undefined> {
  return apiRequest<undefined>("/trash/empty", { method: "POST" });
}
