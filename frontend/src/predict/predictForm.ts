import type { TFunction } from "i18next";
import { ApiError } from "../api/client";
import type { BrowserStorage } from "../storage/browserStorage";
import { buildGraph } from "../inference-graph/graphModel";
import { nodeTitle } from "../inference-graph/nodeText";
import type { BlockType, WorkflowDocument } from "../inference-graph/workflowApi";
import type { PredictionRequest } from "./predictApi";

/** Scopes the form offers today; "items" (Items I chose) arrives with the item picker. */
export type FormScopeKind = "task" | "job";

/** What the person chose to run on. */
export interface ScopeChoice {
  kind: FormScopeKind;
  /** Chosen task, "" when none. */
  taskId: string;
  /** Chosen job of the task, "" when none (used by the "job" scope only). */
  jobId: string;
}

/** Why Predict cannot start, in the order the form checks them. */
export type BlockReason = "archived" | "noVersion" | "noItems" | "noOutput" | "noScope";

/** What the form knows when it decides whether Predict can start; `null` means still loading. */
export interface ReasonInput {
  archived: boolean;
  versionCount: number | null;
  taskCount: number | null;
  hasOutput: boolean | null;
  scope: ScopeChoice;
}

/** Where the message of a refused start sends the person. */
export type ErrorLink = "editor" | "models" | null;

/** A refused start, ready to show: the message key below `predict.` and an optional link. */
export interface StartErrorView {
  key: string;
  link: ErrorLink;
}

/** Prefix of the pinned reference of the Output block (`output@1`). */
const OUTPUT_PREFIX = "output@";

/** Prefix of the local storage key that remembers the last scope of a project. */
export const SCOPE_STORAGE_PREFIX = "vwb.predictScope.";

/** The empty choice: a task scope with nothing chosen. */
export const EMPTY_SCOPE: ScopeChoice = { kind: "task", taskId: "", jobId: "" };

/** Messages of the error codes the start route answers, with the link that helps. */
const START_ERRORS: Readonly<Record<string, StartErrorView>> = {
  prediction_no_output: { key: "new.noOutput", link: "editor" },
  model_not_found: { key: "new.modelMissing", link: "models" },
  workflow_model_not_found: { key: "new.modelMissing", link: "models" },
  project_archived: { key: "new.archived", link: null },
  workflow_version_not_found: { key: "errors.versionGone", link: null },
  task_not_found: { key: "errors.scopeGone", link: null },
  job_not_found: { key: "errors.scopeGone", link: null },
  validation_error: { key: "errors.invalid", link: null },
  network_error: { key: "errors.network", link: null },
};

/**
 * Tells whether a workflow document has an Output block, the block that writes the report Predict shows.
 * @param document - The saved document.
 * @returns True when a node uses the Output block (any version).
 */
export function hasOutputBlock(document: WorkflowDocument): boolean {
  return document.nodes.some((node) => node.block.startsWith(OUTPUT_PREFIX));
}

/**
 * Names the blocks of a workflow in run order, for the one-line path under the version.
 * @param document - The saved document.
 * @param catalog - The block catalog.
 * @param t - The translation function.
 * @returns The node titles (the user's label, or the block name).
 */
export function miniPath(document: WorkflowDocument, catalog: readonly BlockType[], t: TFunction): string[] {
  return buildGraph(document, catalog).nodes.map((node) => nodeTitle(node, t));
}

/**
 * Tells whether the chosen scope names something to run on.
 * @param scope - The choice.
 * @returns True when a task (and, for a job scope, a job) is chosen.
 */
export function scopeReady(scope: ScopeChoice): boolean {
  return scope.taskId !== "" && (scope.kind === "task" || scope.jobId !== "");
}

/**
 * Finds the first reason that keeps Predict disabled (screen spec §4.1 and §7).
 * @param input - What the form knows.
 * @returns The reason, or null when Predict can start (or the form is still loading what decides it).
 */
export function blockReason(input: ReasonInput): BlockReason | null {
  if (input.archived) {
    return "archived";
  }
  if (input.versionCount === 0) {
    return "noVersion";
  }
  if (input.taskCount === 0) {
    return "noItems";
  }
  if (input.hasOutput === false) {
    return "noOutput";
  }
  return scopeReady(input.scope) ? null : "noScope";
}

/**
 * Builds the body of the start request.
 * @param scope - The chosen scope (it must be ready).
 * @param version - The chosen version number.
 * @returns The request.
 */
export function requestOf(scope: ScopeChoice, version: number): PredictionRequest {
  const body = scope.kind === "task" ? { kind: scope.kind, task_id: scope.taskId } : { kind: scope.kind, job_id: scope.jobId };
  return { scope: body, version_number: version };
}

/**
 * Turns a refused start into a message and the link that helps.
 * @param error - The thrown value.
 * @returns The message key below `predict.` and the link.
 */
export function describeStartError(error: unknown): StartErrorView {
  const code = error instanceof ApiError ? error.code : "";
  return START_ERRORS[code] ?? { key: "errors.generic", link: null };
}

/**
 * Reads the last scope used in a project; anything unreadable gives the empty choice.
 * @param storage - The browser storage.
 * @param projectId - The project.
 * @returns The remembered scope.
 */
export function loadLastScope(storage: BrowserStorage, projectId: string): ScopeChoice {
  try {
    const raw: unknown = JSON.parse(storage.getItem(SCOPE_STORAGE_PREFIX + projectId) ?? "null");
    const value = typeof raw === "object" && raw !== null ? (raw as Partial<ScopeChoice>) : {};
    const kind = value.kind === "job" ? "job" : "task";
    const text = (field: unknown): string => (typeof field === "string" ? field : "");
    return { kind, taskId: text(value.taskId), jobId: kind === "job" ? text(value.jobId) : "" };
  } catch {
    return EMPTY_SCOPE;
  }
}

/**
 * Remembers the scope of a started prediction for the next visit (the item selection is never remembered).
 * @param storage - The browser storage.
 * @param projectId - The project.
 * @param scope - The scope.
 */
export function saveLastScope(storage: BrowserStorage, projectId: string, scope: ScopeChoice): void {
  try {
    storage.setItem(SCOPE_STORAGE_PREFIX + projectId, JSON.stringify(scope));
  } catch {
    // A full or blocked storage only loses the convenience of the remembered scope.
  }
}
