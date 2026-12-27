import { MAX_NAME_LENGTH } from "../projectsApi";

/** Everything typed on the New project page so far. */
export interface NewProjectDraft {
  name: string;
  description: string;
}

/** Key of the draft in local storage. */
export const DRAFT_STORAGE_KEY = "vwb.projectDraft";

/** Longest description the page accepts (the server enforces the same limit). */
export const MAX_DESCRIPTION_LENGTH = 2000;

/** Storage the draft lives in; tests pass a fake. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Problems of the draft, as i18n keys below `projects.errors`. */
export interface DraftProblems {
  name: "nameEmpty" | "nameTooLong" | null;
  description: "descriptionTooLong" | null;
}

/**
 * Starts a draft with nothing in it.
 * @returns The empty draft.
 */
export function emptyDraft(): NewProjectDraft {
  return { name: "", description: "" };
}

/**
 * Tells whether the draft holds nothing worth keeping.
 * @param draft - The draft.
 * @returns True when every field is blank.
 */
export function isDraftEmpty(draft: NewProjectDraft): boolean {
  return draft.name.trim() === "" && draft.description.trim() === "";
}

/**
 * Rebuilds a draft from stored JSON, dropping what does not fit (such as the fields of an older version).
 * @param value - The parsed JSON.
 * @returns A valid draft (empty when the value is not an object).
 */
export function draftFrom(value: unknown): NewProjectDraft {
  if (typeof value !== "object" || value === null) {
    return emptyDraft();
  }
  const record = value as Record<string, unknown>;
  return {
    name: typeof record.name === "string" ? record.name : "",
    description: typeof record.description === "string" ? record.description : "",
  };
}

/**
 * Loads the saved draft.
 * @param storage - Where it is kept.
 * @returns The draft; an empty one when none is saved or it cannot be read.
 */
export function loadDraft(storage: DraftStorage): NewProjectDraft {
  try {
    const raw = storage.getItem(DRAFT_STORAGE_KEY);
    return raw === null ? emptyDraft() : draftFrom(JSON.parse(raw));
  } catch {
    return emptyDraft();
  }
}

/**
 * Saves the draft, or forgets it when it is empty; a failing storage is ignored.
 * @param storage - Where to keep it.
 * @param draft - The draft.
 */
export function saveDraft(storage: DraftStorage, draft: NewProjectDraft): void {
  try {
    if (isDraftEmpty(draft)) {
      storage.removeItem(DRAFT_STORAGE_KEY);
    } else {
      storage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(draft));
    }
  } catch {
    // The draft is a convenience: without storage it lives in memory only.
  }
}

/**
 * Checks the draft the way the server will, so most mistakes show before the request.
 * @param draft - The draft.
 * @returns One problem (or null) per field.
 */
export function checkDraft(draft: NewProjectDraft): DraftProblems {
  const name = draft.name.trim();
  return {
    name: name === "" ? "nameEmpty" : name.length > MAX_NAME_LENGTH ? "nameTooLong" : null,
    description: draft.description.trim().length > MAX_DESCRIPTION_LENGTH ? "descriptionTooLong" : null,
  };
}
