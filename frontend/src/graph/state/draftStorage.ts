import type { BrowserStorage } from "../../storage/browserStorage";

/**
 * The local draft of a graph editor (workflow screen spec §3.5): the unsaved document of a project kept in the
 * browser, with the version it started from, so a reload or a later visit can restore it. Adapted from the wizard
 * draft (`projects/new/newProjectDraft.ts`): stored data is untrusted, and a draft that cannot be read is dropped. The key and
 * the shape check of the document come from the editor's versions adapter.
 */

/** Format of the stored record; a record of another format is dropped. */
export const DRAFT_FORMAT = 1;

/** Longest stored draft, in characters; a longer one is neither written nor restored. */
export const MAX_DRAFT_CHARS = 2 * 1024 * 1024;

/** Quiet time after an edit before the draft is written, in milliseconds. */
export const DRAFT_WRITE_DELAY_MS = 300;

/** A kept draft. */
export interface VersionedDraft<TDoc> {
  /** The version the edits started from, or null when the project had no version yet. */
  base: number | null;
  /** When the draft was written (ISO 8601). */
  savedAt: string;
  document: TDoc;
}

/** Tells whether a stored value has the shape of a document. */
export type DocumentCheck<TDoc> = (value: unknown) => value is TDoc;

/**
 * Tells whether a value is a plain object (not null, not an array).
 * @param value - Any value.
 * @returns True for an object.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Rebuilds a draft from stored JSON.
 * @param value - The parsed JSON.
 * @param isDocument - The shape check of the document.
 * @returns The draft, or null when the value is not a draft of the current format.
 */
export function draftFrom<TDoc>(value: unknown, isDocument: DocumentCheck<TDoc>): VersionedDraft<TDoc> | null {
  if (!isRecord(value) || value.format !== DRAFT_FORMAT) {
    return null;
  }
  const { base, savedAt, document } = value;
  const baseOk = base === null || (typeof base === "number" && Number.isInteger(base) && base > 0);
  const savedOk = typeof savedAt === "string" && !Number.isNaN(Date.parse(savedAt));
  if (!baseOk || !savedOk || !isDocument(document)) {
    return null;
  }
  return { base, savedAt, document };
}

/**
 * Forgets a draft; a failing storage is ignored.
 * @param storage - Where it is kept.
 * @param key - Its key.
 */
export function removeDraft(storage: BrowserStorage, key: string): void {
  try {
    storage.removeItem(key);
  } catch {
    // Without storage there is nothing to forget.
  }
}

/**
 * Loads a draft. A draft that is too long, is not JSON or does not have the draft shape is removed, so it never breaks
 * the editor again.
 * @param storage - Where it is kept.
 * @param key - Its key.
 * @param isDocument - The shape check of the document.
 * @returns The draft, or null when there is none or it cannot be read.
 */
export function readDraft<TDoc>(storage: BrowserStorage, key: string, isDocument: DocumentCheck<TDoc>): VersionedDraft<TDoc> | null {
  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch {
    return null;
  }
  if (raw === null) {
    return null;
  }
  let draft: VersionedDraft<TDoc> | null = null;
  if (raw.length <= MAX_DRAFT_CHARS) {
    try {
      draft = draftFrom(JSON.parse(raw), isDocument);
    } catch {
      draft = null;
    }
  }
  if (draft === null) {
    removeDraft(storage, key);
  }
  return draft;
}

/**
 * Writes a draft. A draft longer than {@link MAX_DRAFT_CHARS} is not written; a full or blocked storage is ignored
 * (the edits stay in memory).
 * @param storage - Where to keep it.
 * @param key - Its key.
 * @param draft - The draft.
 * @returns True when the draft was written.
 */
export function writeDraft<TDoc>(storage: BrowserStorage, key: string, draft: VersionedDraft<TDoc>): boolean {
  const text = JSON.stringify({ format: DRAFT_FORMAT, ...draft });
  if (text.length > MAX_DRAFT_CHARS) {
    return false;
  }
  try {
    storage.setItem(key, text);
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
export function sameDocument(left: unknown, right: unknown): boolean {
  return left === right || stableJson(left) === stableJson(right);
}
