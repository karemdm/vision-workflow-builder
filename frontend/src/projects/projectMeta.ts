import { browserStorage } from "../storage/browserStorage";
import type { TemplateId } from "./templates";

/** Details of a project the server does not store yet; they stay in this browser, per project. */
export interface ProjectMeta {
  description: string;
  template: TemplateId | null;
}

/** Minimal storage interface so tests can pass a fake. */
export type MetaStorage = Pick<Storage, "getItem" | "setItem">;

/**
 * Builds the storage key of a project's details.
 * @param projectId - Project id.
 * @returns The key.
 */
export function metaKey(projectId: string): string {
  return `vwb.project.${projectId}.meta`;
}

/**
 * Keeps the details of a project in the browser; a full or blocked storage is ignored.
 * @param projectId - Project id.
 * @param meta - The details.
 * @param storage - Where to keep them.
 */
export function saveProjectMeta(projectId: string, meta: ProjectMeta, storage: MetaStorage = browserStorage()): void {
  try {
    storage.setItem(metaKey(projectId), JSON.stringify(meta));
  } catch {
    // The details are optional: without storage they are simply not kept.
  }
}

/**
 * Reads the description kept for a project.
 * @param projectId - Project id.
 * @param storage - Where the details are kept.
 * @returns The description, or an empty string when there is none or it cannot be read.
 */
export function readProjectDescription(projectId: string, storage: MetaStorage = browserStorage()): string {
  try {
    const raw = storage.getItem(metaKey(projectId));
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    if (typeof parsed === "object" && parsed !== null && "description" in parsed && typeof parsed.description === "string") {
      return parsed.description;
    }
  } catch {
    // Unreadable details count as none.
  }
  return "";
}
