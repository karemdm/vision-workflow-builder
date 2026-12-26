import type { BrowserStorage } from "../storage/browserStorage";
import type { DocumentEdge, DocumentNode, Endpoint, WorkflowDocument } from "./workflowApi";

/**
 * The local draft of the workflow editor (screen spec §3.5): the unsaved document of a project kept in the browser,
 * with the version it started from, so a reload or a later visit can restore it. Adapted from the wizard draft
 * (`projects/wizardDraft.ts`): stored data is untrusted, and a draft that cannot be read is dropped.
 */

/** Prefix of the draft's key in local storage; the project id follows it. */
export const WORKFLOW_DRAFT_PREFIX = "vwb.workflowDraft.";

/** Format of the stored record; a record of another format is dropped. */
export const WORKFLOW_DRAFT_FORMAT = 1;

/** Longest stored draft, in characters; a longer one is neither written nor restored. */
export const MAX_DRAFT_CHARS = 2 * 1024 * 1024;

/** Quiet time after an edit before the draft is written, in milliseconds. */
export const DRAFT_WRITE_DELAY_MS = 300;

/** A kept draft. */
export interface WorkflowDraft {
  /** The version the edits started from, or null when the project had no version yet. */
  base: number | null;
  /** When the draft was written (ISO 8601). */
  savedAt: string;
  document: WorkflowDocument;
}

/**
 * Builds the key of a project's draft.
 * @param projectId - The project.
 * @returns The key.
 */
export function draftKey(projectId: string): string {
  return `${WORKFLOW_DRAFT_PREFIX}${projectId}`;
}

/**
 * Tells whether a value is a plain object (not null, not an array).
 * @param value - Any value.
 * @returns True for an object.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Tells whether a value is an edge end.
 * @param value - Any value.
 * @returns True for `{ node, port }` with text values.
 */
function isEndpoint(value: unknown): value is Endpoint {
  return isRecord(value) && typeof value.node === "string" && typeof value.port === "string";
}

/**
 * Tells whether a value is a workflow node.
 * @param value - Any value.
 * @returns True when every field has its type.
 */
function isNode(value: unknown): value is DocumentNode {
  if (!isRecord(value)) {
    return false;
  }
  const classes = value.class_set;
  const classSetOk = classes === null || (Array.isArray(classes) && classes.every((name) => typeof name === "string" || name === null));
  return typeof value.id === "string" && typeof value.block === "string" && isRecord(value.params) && isRecord(value.ui) && classSetOk;
}

/**
 * Tells whether a value is a workflow edge.
 * @param value - Any value.
 * @returns True when every field has its type.
 */
function isEdge(value: unknown): value is DocumentEdge {
  return isRecord(value) && typeof value.id === "string" && isEndpoint(value.source) && isEndpoint(value.target);
}

/**
 * Tells whether a value has the shape of a workflow document (the server checks the rest when it is saved).
 * @param value - Any value.
 * @returns True for a document.
 */
export function isWorkflowDocument(value: unknown): value is WorkflowDocument {
  return (
    isRecord(value) &&
    typeof value.schema_version === "number" &&
    Array.isArray(value.nodes) &&
    value.nodes.every(isNode) &&
    Array.isArray(value.edges) &&
    value.edges.every(isEdge)
  );
}

/**
 * Rebuilds a draft from stored JSON.
 * @param value - The parsed JSON.
 * @returns The draft, or null when the value is not a draft of the current format.
 */
export function draftFrom(value: unknown): WorkflowDraft | null {
  if (!isRecord(value) || value.format !== WORKFLOW_DRAFT_FORMAT) {
    return null;
  }
  const { base, savedAt, document } = value;
  const baseOk = base === null || (typeof base === "number" && Number.isInteger(base) && base > 0);
  const savedOk = typeof savedAt === "string" && !Number.isNaN(Date.parse(savedAt));
  if (!baseOk || !savedOk || !isWorkflowDocument(document)) {
    return null;
  }
  return { base, savedAt, document };
}

/**
 * Forgets a project's draft; a failing storage is ignored.
 * @param storage - Where it is kept.
 * @param projectId - The project.
 */
export function removeDraft(storage: BrowserStorage, projectId: string): void {
  try {
    storage.removeItem(draftKey(projectId));
  } catch {
    // Without storage there is nothing to forget.
  }
}

/**
 * Loads a project's draft. A draft that is too long, is not JSON or does not have the draft shape is removed, so it
 * never breaks the editor again.
 * @param storage - Where it is kept.
 * @param projectId - The project.
 * @returns The draft, or null when there is none or it cannot be read.
 */
export function readDraft(storage: BrowserStorage, projectId: string): WorkflowDraft | null {
  let raw: string | null;
  try {
    raw = storage.getItem(draftKey(projectId));
  } catch {
    return null;
  }
  if (raw === null) {
    return null;
  }
  let draft: WorkflowDraft | null = null;
  if (raw.length <= MAX_DRAFT_CHARS) {
    try {
      draft = draftFrom(JSON.parse(raw));
    } catch {
      draft = null;
    }
  }
  if (draft === null) {
    removeDraft(storage, projectId);
  }
  return draft;
}

/**
 * Writes a project's draft. A draft longer than {@link MAX_DRAFT_CHARS} is not written; a full or blocked storage is
 * ignored (the edits stay in memory).
 * @param storage - Where to keep it.
 * @param projectId - The project.
 * @param draft - The draft.
 * @returns True when the draft was written.
 */
export function writeDraft(storage: BrowserStorage, projectId: string, draft: WorkflowDraft): boolean {
  const text = JSON.stringify({ format: WORKFLOW_DRAFT_FORMAT, ...draft });
  if (text.length > MAX_DRAFT_CHARS) {
    return false;
  }
  try {
    storage.setItem(draftKey(projectId), text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Writes a value as JSON with the keys of every object sorted, so equal documents give equal text.
 * @param value - A JSON value.
 * @returns The text.
 */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(",")}]`;
  }
  if (isRecord(value)) {
    const keys = Object.keys(value)
      .filter((key) => value[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/**
 * Tells whether two documents hold the same content, whatever the order of their keys.
 * @param left - One document.
 * @param right - The other.
 * @returns True when they are equal.
 */
export function sameDocument(left: WorkflowDocument, right: WorkflowDocument): boolean {
  return left === right || stableJson(left) === stableJson(right);
}
