import { apiRequest } from "../api/client";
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
 * Brings a project back from the trash under its own name.
 * @param id - Project id.
 * @returns The project.
 */
export function restoreProject(id: string): Promise<Project> {
  return apiRequest<Project>(trashPath(id, "restore"), { method: "POST" });
}
