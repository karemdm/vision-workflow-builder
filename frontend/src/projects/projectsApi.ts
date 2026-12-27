import { apiRequest } from "../api/client";

/** A project as the API returns it. */
export interface Project {
  id: string;
  name: string;
  description: string | null;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

/** A class of a project's catalog. */
export interface ProjectClass {
  id: string;
  project_id: string;
  name: string;
  color: string | null;
  position: number;
  archived: boolean;
}

/** Desired state of one catalog entry (omit `id` to create a class). */
export interface ClassSpec {
  name: string;
  color?: string | null;
  id?: string;
}

/** Longest project or class name the server accepts. */
export const MAX_NAME_LENGTH = 200;

/**
 * Builds the path of one project route.
 * @param id - Project id.
 * @param action - Optional trailing segment, such as "archive".
 * @returns The route path below the API prefix.
 */
function projectPath(id: string, action?: string): string {
  const base = `/projects/${encodeURIComponent(id)}`;
  return action === undefined ? base : `${base}/${action}`;
}

/**
 * Loads one project.
 * @param id - Project id.
 * @returns The project.
 */
export function getProject(id: string): Promise<Project> {
  return apiRequest<Project>(projectPath(id));
}

/**
 * Creates a project.
 * @param name - Its name.
 * @param description - Its description; left out of the request when blank.
 * @returns The new project.
 */
export function createProject(name: string, description = ""): Promise<Project> {
  return apiRequest<Project>("/projects", { method: "POST" }, description === "" ? { name } : { name, description });
}

/**
 * Renames a project.
 * @param id - Project id.
 * @param name - The new name.
 * @returns The updated project.
 */
export function renameProject(id: string, name: string): Promise<Project> {
  return apiRequest<Project>(projectPath(id), { method: "PATCH" }, { name });
}

/**
 * Archives or brings back a project.
 * @param id - Project id.
 * @param archive - True to archive, false to unarchive.
 * @returns The updated project.
 */
export function setProjectArchived(id: string, archive: boolean): Promise<Project> {
  return apiRequest<Project>(projectPath(id, archive ? "archive" : "unarchive"), { method: "POST" });
}

/**
 * Replaces the active class list of a project.
 * @param id - Project id.
 * @param classes - Desired classes in order.
 * @returns The saved classes.
 */
export function saveClasses(id: string, classes: readonly ClassSpec[]): Promise<ProjectClass[]> {
  return apiRequest<ProjectClass[]>(projectPath(id, "classes"), { method: "PUT" }, { classes });
}
