import { MAX_NAME_LENGTH } from "./projectsApi";
import { isTemplateId, type TemplateId } from "./templates";

/** One class of the draft; `key` only identifies the row while editing. */
export interface DraftClass {
  key: string;
  name: string;
}

/** Everything typed in the wizard so far. */
export interface WizardDraft {
  name: string;
  description: string;
  template: TemplateId | null;
  classes: DraftClass[];
  /** Id of the project an earlier try created, when saving its classes failed; the next try reuses it. */
  projectId: string | null;
}

/** Key of the draft in local storage. */
export const DRAFT_STORAGE_KEY = "vwb.projectDraft";

/** Longest description the wizard accepts (kept in this browser only). */
export const MAX_DESCRIPTION_LENGTH = 1000;

/** Storage the draft lives in; tests pass a fake. */
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Problems of the draft, as i18n keys below `wizard.errors`. */
export interface DraftProblems {
  name: "nameEmpty" | "nameTooLong" | null;
  description: "descriptionTooLong" | null;
  classes: ClassProblem | null;
}

/**
 * Starts a draft with nothing in it.
 * @returns The empty draft.
 */
export function emptyDraft(): WizardDraft {
  return { name: "", description: "", template: null, classes: [], projectId: null };
}

/**
 * Tells whether the draft holds nothing worth keeping.
 * @param draft - The draft.
 * @returns True when every field is blank.
 */
export function isDraftEmpty(draft: WizardDraft): boolean {
  return draft.name.trim() === "" && draft.description.trim() === "" && draft.template === null && draft.classes.length === 0 && draft.projectId === null;
}

/**
 * Makes a new row key.
 * @returns A key that is unique inside the draft.
 */
export function newClassKey(): string {
  return `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Reads a class row from untrusted stored data.
 * @param value - Any value.
 * @returns The row, or null when it has no text name.
 */
function toDraftClass(value: unknown): DraftClass | null {
  if (typeof value !== "object" || value === null || !("name" in value) || typeof value.name !== "string") {
    return null;
  }
  const key = "key" in value && typeof value.key === "string" ? value.key : newClassKey();
  return { key, name: value.name };
}

/**
 * Rebuilds a draft from stored JSON, dropping what does not fit.
 * @param value - The parsed JSON.
 * @returns A valid draft (empty when the value is not an object).
 */
export function draftFrom(value: unknown): WizardDraft {
  const draft = emptyDraft();
  if (typeof value !== "object" || value === null) {
    return draft;
  }
  const record = value as Record<string, unknown>;
  const rows = Array.isArray(record.classes) ? (record.classes as unknown[]) : [];
  return {
    name: typeof record.name === "string" ? record.name : "",
    description: typeof record.description === "string" ? record.description : "",
    template: isTemplateId(record.template) ? record.template : null,
    classes: rows.map(toDraftClass).filter((row): row is DraftClass => row !== null),
    projectId: typeof record.projectId === "string" && record.projectId !== "" ? record.projectId : null,
  };
}

/**
 * Loads the saved draft.
 * @param storage - Where it is kept.
 * @returns The draft; an empty one when none is saved or it cannot be read.
 */
export function loadDraft(storage: DraftStorage): WizardDraft {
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
export function saveDraft(storage: DraftStorage, draft: WizardDraft): void {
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

/** Problem of one class row. */
export type ClassProblem = "classEmpty" | "classTooLong" | "classTwice";

/**
 * Finds the problem of each class row: blank names, names longer than the server accepts, and names that repeat an
 * earlier row (ignoring case).
 * @param classes - The rows.
 * @returns One entry per row: its problem, or null.
 */
export function classProblems(classes: readonly DraftClass[]): (ClassProblem | null)[] {
  const seen = new Set<string>();
  return classes.map((row) => {
    const trimmed = row.name.trim();
    const name = trimmed.toLowerCase();
    if (name === "") {
      return "classEmpty";
    }
    if (trimmed.length > MAX_NAME_LENGTH) {
      return "classTooLong";
    }
    const twice = seen.has(name);
    seen.add(name);
    return twice ? "classTwice" : null;
  });
}

/**
 * Checks the draft the way the server will, so most mistakes show before the request.
 * @param draft - The draft.
 * @returns One problem (or null) per part of the draft.
 */
export function checkDraft(draft: WizardDraft): DraftProblems {
  const name = draft.name.trim();
  return {
    name: name === "" ? "nameEmpty" : name.length > MAX_NAME_LENGTH ? "nameTooLong" : null,
    description: draft.description.length > MAX_DESCRIPTION_LENGTH ? "descriptionTooLong" : null,
    classes: classProblems(draft.classes).find((problem) => problem !== null) ?? null,
  };
}
