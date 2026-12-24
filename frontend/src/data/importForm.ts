import { ApiError } from "../api/client";
import type { ImportRequest } from "./dataApi";

/** Steps of the import flow, in order (the `step` query parameter). */
export const IMPORT_STEPS = ["source", "settings", "confirm"] as const;

/** One step of the import flow. */
export type ImportStep = (typeof IMPORT_STEPS)[number];

/** Fields of the import form. Numbers stay text while typing; {@link toRequest} parses them. */
export interface ImportForm {
  path: string;
  name: string;
  jobSize: string;
  recursive: boolean;
  targetFps: string;
  everyNth: string;
  maxFrames: string;
  frameFormat: "jpg" | "png";
  nearDuplicateDistance: string;
}

/** Name of a form field. */
export type ImportField = keyof ImportForm;

/** Error codes of a field, translated as `import.errors.field.<code>`. */
export type FieldErrorCode =
  | "required"
  | "integer"
  | "positive"
  | "nonNegative"
  | "max"
  | "tooLong"
  | "pathUnsafe"
  | "server";

/** Largest value (or longest text) the server accepts for each bounded field (`import_schemas.py`). */
export const LIMITS = {
  path: 4096,
  name: 200,
  jobSize: 1000,
  targetFps: 1000,
  everyNth: 1_000_000_000,
  maxFrames: 1_000_000_000,
  nearDuplicateDistance: 64,
} as const;

/** Error of each field that has one. */
export type FieldErrors = Partial<Record<ImportField, FieldErrorCode>>;

/** Starting values: 50 items per job, 1 frame per second (01-product §3.3). */
export const DEFAULT_FORM: ImportForm = {
  path: "",
  name: "",
  jobSize: "50",
  recursive: true,
  targetFps: "1",
  everyNth: "",
  maxFrames: "",
  frameFormat: "jpg",
  nearDuplicateDistance: "4",
};

/** Fields the server names, mapped to the form field. */
const SERVER_FIELDS: Readonly<Record<string, ImportField>> = {
  path: "path",
  name: "name",
  job_size: "jobSize",
  recursive: "recursive",
  target_fps: "targetFps",
  every_nth: "everyNth",
  max_frames: "maxFrames",
  frame_format: "frameFormat",
  near_duplicate_distance: "nearDuplicateDistance",
};

/** Fields shown in the collapsed "Advanced" group of the Settings step. */
export const ADVANCED_FIELDS: readonly ImportField[] = ["everyNth", "maxFrames", "frameFormat", "nearDuplicateDistance"];

/**
 * Tells which step holds a field.
 * @param field - The field.
 * @returns The step.
 */
export function stepOf(field: ImportField): ImportStep {
  return field === "path" ? "source" : "settings";
}

/**
 * Parses an optional whole number.
 * @param text - The typed text.
 * @returns The number, `null` when empty, `NaN` when it is not a whole number.
 */
function wholeNumber(text: string): number | null {
  const trimmed = text.trim();
  return trimmed === "" ? null : /^-?\d+$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/**
 * Parses an optional decimal number.
 * @param text - The typed text.
 * @returns The number, `null` when empty, `NaN` when it is not a number.
 */
function decimalNumber(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  return trimmed === "" ? null : /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/**
 * Checks the form before it is sent; the server checks again and has the last word.
 * @param form - The form.
 * @returns The errors, empty when the form can be sent.
 */
export function validateForm(form: ImportForm): FieldErrors {
  const errors: FieldErrors = {};
  if (form.path.trim() === "") {
    errors.path = "required";
  } else if (form.path.trim().length > LIMITS.path) {
    errors.path = "tooLong";
  }
  if (form.name.trim().length > LIMITS.name) {
    errors.name = "tooLong";
  }
  const whole: [ImportField & keyof typeof LIMITS, number, boolean][] = [
    ["jobSize", 1, true],
    ["nearDuplicateDistance", 0, true],
    ["everyNth", 1, false],
    ["maxFrames", 1, false],
  ];
  for (const [field, min, required] of whole) {
    const code = wholeError(wholeNumber(form[field]), min, LIMITS[field], required);
    if (code !== null) {
      errors[field] = code;
    }
  }
  const fps = decimalNumber(form.targetFps);
  if (fps === null) {
    errors.targetFps = "required";
  } else if (Number.isNaN(fps) || fps <= 0) {
    errors.targetFps = "positive";
  } else if (fps > LIMITS.targetFps) {
    errors.targetFps = "max";
  }
  return errors;
}

/**
 * Checks one whole-number field against its bounds.
 * @param value - The parsed value: `null` when empty, `NaN` when not a whole number.
 * @param min - Smallest accepted value.
 * @param max - Largest accepted value.
 * @param required - Whether an empty field is an error.
 * @returns The error code, or `null` when the value is fine.
 */
function wholeError(value: number | null, min: number, max: number, required: boolean): FieldErrorCode | null {
  if (value === null) {
    return required ? "required" : null;
  }
  if (Number.isNaN(value)) {
    return "integer";
  }
  if (value < min) {
    return min === 0 ? "nonNegative" : "positive";
  }
  return value > max ? "max" : null;
}

/**
 * Builds the request body of a valid form.
 * @param form - The form; call {@link validateForm} first.
 * @returns The body of the preview and import routes.
 */
export function toRequest(form: ImportForm): ImportRequest {
  return {
    path: form.path.trim(),
    name: form.name.trim() === "" ? null : form.name.trim(),
    job_size: wholeNumber(form.jobSize) ?? 50,
    recursive: form.recursive,
    target_fps: decimalNumber(form.targetFps) ?? 1,
    every_nth: wholeNumber(form.everyNth),
    max_frames: wholeNumber(form.maxFrames),
    frame_format: form.frameFormat,
    near_duplicate_distance: wholeNumber(form.nearDuplicateDistance) ?? 4,
  };
}

/**
 * Finds the form field an error of the API is about: the `field` param of coded errors (`path_unsafe`), or the
 * last location segment of the first problem of a `validation_error`.
 * @param error - The error.
 * @returns The field, or `null` when the error is not about one field.
 */
export function fieldOfError(error: unknown): ImportField | null {
  if (!(error instanceof ApiError)) {
    return null;
  }
  if (error.code === "path_unsafe") {
    return "path";
  }
  const named = error.params.field;
  if (typeof named === "string") {
    return SERVER_FIELDS[named] ?? null;
  }
  const problems = error.params.errors;
  if (Array.isArray(problems)) {
    const loc: unknown = (problems[0] as { loc?: unknown } | undefined)?.loc;
    const last = Array.isArray(loc) ? (loc[loc.length - 1] as unknown) : undefined;
    return typeof last === "string" ? (SERVER_FIELDS[last] ?? null) : null;
  }
  return null;
}

/**
 * Tells which form field the server refused, as the error map the steps show next to the field.
 * @param error - The error of the preview or the import.
 * @returns The errors (empty when the error is not about a field).
 */
export function serverFieldErrors(error: unknown): FieldErrors {
  const field = fieldOfError(error);
  if (field === null) {
    return {};
  }
  return { [field]: error instanceof ApiError && error.code === "path_unsafe" ? "pathUnsafe" : "server" };
}

/** The part of `Storage` the saved form uses. */
export type FormStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Storage that keeps nothing, for when the browser refuses access to `sessionStorage`. */
const NO_STORAGE: FormStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };

/**
 * Gets the storage that keeps the form for this tab. Merely reading `window.sessionStorage` throws when the browser
 * blocks storage, so every use goes through this getter.
 * @returns `sessionStorage`, or a storage that keeps nothing when it is not available.
 */
export function sessionForms(): FormStorage {
  try {
    return window.sessionStorage;
  } catch {
    return NO_STORAGE;
  }
}

/**
 * Reads the saved form of a project, filling any missing field with its default.
 * @param storage - Where the form is kept for this tab (`sessionStorage`).
 * @param projectId - The project.
 * @returns The form.
 */
export function loadForm(storage: Pick<Storage, "getItem">, projectId: string): ImportForm {
  try {
    const raw = storage.getItem(formKey(projectId));
    const saved: unknown = raw === null ? null : JSON.parse(raw);
    return typeof saved === "object" && saved !== null ? { ...DEFAULT_FORM, ...(saved as Partial<ImportForm>) } : DEFAULT_FORM;
  } catch {
    return DEFAULT_FORM;
  }
}

/**
 * Saves the form of a project for this tab, so refresh and Back restore every step; ignored when storage is full
 * or unavailable.
 * @param storage - Where to keep it.
 * @param projectId - The project.
 * @param form - The form.
 */
export function saveForm(storage: Pick<Storage, "setItem">, projectId: string, form: ImportForm): void {
  try {
    storage.setItem(formKey(projectId), JSON.stringify(form));
  } catch {
    // Storage is a convenience: without it the form simply starts again after a refresh.
  }
}

/**
 * Forgets the saved form of a project.
 * @param storage - Where it is kept.
 * @param projectId - The project.
 */
export function clearForm(storage: Pick<Storage, "removeItem">, projectId: string): void {
  try {
    storage.removeItem(formKey(projectId));
  } catch {
    // Nothing to forget when storage is unavailable.
  }
}

/**
 * Storage key of the form of a project.
 * @param projectId - The project.
 * @returns The key.
 */
function formKey(projectId: string): string {
  return `vwb.import.${projectId}`;
}
