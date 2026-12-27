/**
 * The versions adapter of 13-slice1-contracts §8.2: how a graph editor reaches the saved versions of its document (an
 * inference workflow, a project pipeline), so the draft and save hooks of `graph/state` serve both editors. Pure types
 * and helpers: no React, no domain module.
 */
import type { QueryClient } from "@tanstack/react-query";
import { ApiError } from "../../api/client";

/** A saved version of a document. */
export interface Version<TDoc> {
  id: string;
  project_id: string;
  number: number;
  content_hash: string;
  note: string | null;
  created_at: string;
  document: TDoc;
}

/** What a save gave: the version, and whether it was created (201) or the latest one was unchanged (200). */
export interface SavedVersion<TDoc> {
  version: Version<TDoc>;
  created: boolean;
}

/** What a check of a draft answers; drafts may be invalid, so it lists the issues. */
export interface ValidationResult {
  valid: boolean;
  issues: readonly unknown[];
}

/** What a save sends. */
export interface SaveRequest<TDoc> {
  document: TDoc;
  /** The version the draft started from; null for the first save. A newer latest version is a conflict. */
  baseNumber: number | null;
  note?: string | null;
}

/**
 * The saved versions of one kind of document. The contract's members come first; the last four are what the shared
 * hooks also need: the error code of an invalid graph, the shape check of a stored draft, and the query cache.
 */
export interface VersionsAdapter<TDoc> {
  /** Local storage key of a project's draft, such as `vwb.workflowDraft.<pid>`. */
  draftKey(projectId: string): string;
  /** Loads the latest version, or null when the project has none yet. */
  latest(projectId: string): Promise<Version<TDoc> | null>;
  /** Loads one version. */
  get(projectId: string, number: number): Promise<Version<TDoc>>;
  /** Saves a document as the next version. */
  save(projectId: string, body: SaveRequest<TDoc>): Promise<SavedVersion<TDoc>>;
  /** Checks a draft without saving it. */
  validate(projectId: string, document: TDoc): Promise<ValidationResult>;
  /** Error code of a save whose base is not the latest version. */
  conflictCode: "workflow_version_conflict" | "pipeline_version_conflict";
  /** Error code of a save refused because the graph has issues. */
  invalidCode: "workflow_invalid" | "pipeline_invalid";
  /** Tells whether a stored value has the shape of a document (stored data is untrusted). */
  isDocument(value: unknown): value is TDoc;
  /** Query key of the save mutation of a project, so a screen can tell a save is in flight. */
  saveKey(projectId: string): readonly unknown[];
  /** Puts a saved version in the query cache as the latest, which opens it. */
  cacheSaved(client: QueryClient, projectId: string, version: Version<TDoc>): void;
}

/** Error code of a save refused because the project is archived (shared by both documents). */
export const ARCHIVED = "project_archived";

/**
 * Tells the newest version from a conflict answer.
 * @param error - The error of a save.
 * @param code - The conflict code of the document.
 * @returns The latest version number, or null when the error is not a conflict (or names no number).
 */
export function conflictLatest(error: unknown, code: string): number | null {
  if (!(error instanceof ApiError) || error.code !== code) {
    return null;
  }
  const latest = error.params.latest_number;
  return typeof latest === "number" ? latest : null;
}

/** The version calls of one document, in the server's own shape (13 §7.1). */
export interface VersionCalls<TDoc> {
  /** Loads a version, or the latest one for `null`. */
  load: (projectId: string, number: number | null) => Promise<Version<TDoc>>;
  /** Saves a document as the next version. */
  save: (projectId: string, body: { document: TDoc; base_number: number | null; note: string | null }) => Promise<SavedVersion<TDoc>>;
  /** Checks a draft without saving it. */
  validate: (projectId: string, document: TDoc) => Promise<ValidationResult>;
}

/** The members of a versions adapter that are not version calls. */
export type VersionsSpecifics<TDoc> = Omit<VersionsAdapter<TDoc>, "latest" | "get" | "save" | "validate">;

/**
 * Loads a latest version, giving null when the project has none yet (a 404 answer).
 * @param load - Loads the latest version.
 * @returns The version, or null.
 */
export async function latestOrNull<TDoc>(load: () => Promise<Version<TDoc>>): Promise<Version<TDoc> | null> {
  try {
    return await load();
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }
    throw error;
  }
}

/**
 * Makes a versions adapter from a document's version calls and its specifics.
 * @param calls - The version calls.
 * @param specifics - The draft key, the codes, the shape check and the query cache.
 * @returns The adapter.
 */
export function versionsAdapter<TDoc>(calls: VersionCalls<TDoc>, specifics: VersionsSpecifics<TDoc>): VersionsAdapter<TDoc> {
  return {
    ...specifics,
    latest: (projectId) => latestOrNull(() => calls.load(projectId, null)),
    get: (projectId, number) => calls.load(projectId, number),
    save: (projectId, { document, baseNumber, note }) => calls.save(projectId, { document, base_number: baseNumber, note: note ?? null }),
    validate: calls.validate,
  };
}
