/**
 * The Import tab's form (stage-data.md §5.3): the Import block's parameters of docs/design/13-slice1-contracts.md §5.1
 * as text fields while typing, their checks (the limits of `blocks/import_data/params.py`), the parameters they make
 * and the preview request of today's `POST …/imports/preview`. Moved from `data/importForm.ts`.
 */
import { ApiError } from "../../api/client";
import type { ImportRequest } from "../../data/dataApi";

/** Steps of the Import tab, in order (the `step` query parameter). */
export const IMPORT_STEPS = ["source", "settings", "check"] as const;

/** One step of the Import tab. */
export type ImportStep = (typeof IMPORT_STEPS)[number];

/** Fields of the form. Numbers stay text while typing; {@link toParams} parses them. */
export interface ImportForm {
  path: string;
  /** Into a new task, or at the end of an existing one. */
  target: "new" | "existing";
  /** Name of the new task; empty names it after the folder. */
  name: string;
  /** The existing task. */
  taskId: string;
  jobSize: string;
  /** Video frames by time, or every Nth frame. */
  sampling: "time" | "every_nth";
  fps: string;
  everyNth: string;
  frameFormat: "jpg" | "png";
  /** Whether the blocks after it read the items of every run or of the last run only. */
  output: "all_runs" | "last_run";
  /** For prediction only (decision 31): the images only receive predictions, out of the measure set and Annotate. */
  predictOnly: boolean;
}

/** Name of a form field. */
export type ImportField = keyof ImportForm;

/** Error codes of a field, translated as `import.errors.field.<code>`. */
export type FieldErrorCode = "required" | "integer" | "positive" | "max" | "tooLong" | "pathUnsafe" | "server";

/** Error of each field that has one. */
export type FieldErrors = Partial<Record<ImportField, FieldErrorCode>>;

/** Largest value (or longest text) the block accepts for each bounded field (`params.py`). */
export const LIMITS = { path: 4096, name: 200, jobSize: 1000, fps: 1000, everyNth: 1_000_000_000 } as const;

/** Images per job by default (decision 4). */
export const DEFAULT_JOB_SIZE = 50;

/** Frames per second kept from a video by default. */
export const DEFAULT_FPS = 1;

/** Starting values: a new task named after the folder, 50 images per job, one frame per second, for every use. */
export const DEFAULT_FORM: ImportForm = {
  path: "",
  target: "new",
  name: "",
  taskId: "",
  jobSize: String(DEFAULT_JOB_SIZE),
  sampling: "time",
  fps: String(DEFAULT_FPS),
  everyNth: "",
  frameFormat: "jpg",
  output: "all_runs",
  predictOnly: false,
};

/** Fields shown in the collapsed "Advanced" group of the settings step. */
export const ADVANCED_FIELDS: readonly ImportField[] = ["frameFormat", "output"];

/** Fields the server names (preview names, then block parameter names), mapped to the form field. */
const SERVER_FIELDS: Readonly<Record<string, ImportField>> = {
  path: "path",
  source_path: "path",
  name: "name",
  "target.name": "name",
  "target.task_id": "taskId",
  task_id: "taskId",
  job_size: "jobSize",
  target_fps: "fps",
  "sampling.fps": "fps",
  every_nth: "everyNth",
  "sampling.n": "everyNth",
  frame_format: "frameFormat",
  output: "output",
  predict_only: "predictOnly",
};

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
 * Parses an optional decimal number; a comma is read as the decimal point.
 * @param text - The typed text.
 * @returns The number, `null` when empty, `NaN` when it is not a number.
 */
function decimalNumber(text: string): number | null {
  const trimmed = text.trim().replace(",", ".");
  return trimmed === "" ? null : /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : Number.NaN;
}

/**
 * Checks a required number against its bounds.
 * @param value - The parsed value: `null` when empty, `NaN` when not a number of the right kind.
 * @param max - Largest accepted value.
 * @param whole - Whether only whole numbers are accepted (decimals must be above zero).
 * @returns The error code, or `null` when the value is fine.
 */
function numberError(value: number | null, max: number, whole: boolean): FieldErrorCode | null {
  if (value === null) {
    return "required";
  }
  if (Number.isNaN(value)) {
    return whole ? "integer" : "positive";
  }
  if (whole ? value < 1 : value <= 0) {
    return "positive";
  }
  return value > max ? "max" : null;
}

/**
 * Checks the form; only the fields that apply are checked (the task name of a new task, the frame rate when sampling by
 * time…). The server checks again and has the last word.
 * @param form - The form.
 * @returns The errors, empty when the block can run with these values.
 */
export function validateForm(form: ImportForm): FieldErrors {
  const errors: FieldErrors = {};
  const path = form.path.trim();
  if (path === "") {
    errors.path = "required";
  } else if (path.length > LIMITS.path) {
    errors.path = "tooLong";
  }
  if (form.target === "new" && form.name.trim().length > LIMITS.name) {
    errors.name = "tooLong";
  }
  if (form.target === "existing" && form.taskId === "") {
    errors.taskId = "required";
  }
  const checks: [ImportField, FieldErrorCode | null][] = [
    ["jobSize", form.target === "new" ? numberError(wholeNumber(form.jobSize), LIMITS.jobSize, true) : null],
    ["fps", form.sampling === "time" ? numberError(decimalNumber(form.fps), LIMITS.fps, false) : null],
    ["everyNth", form.sampling === "every_nth" ? numberError(wholeNumber(form.everyNth), LIMITS.everyNth, true) : null],
  ];
  for (const [field, code] of checks) {
    if (code !== null) {
      errors[field] = code;
    }
  }
  return errors;
}

/**
 * Tells whether the form can be kept as the block's parameters in the canvas draft: every value is valid, except that a
 * draft may still have no source folder (it is required only to run).
 * @param errors - The errors of {@link validateForm}.
 * @returns True when the parameters can be written.
 */
export function isDraftable(errors: FieldErrors): boolean {
  return Object.entries(errors).every(([field, code]) => field === "path" && code === "required");
}

/**
 * Builds the block parameters of a draftable form, keeping the fields the form does not show (such as `adopted`).
 * @param form - The form; check it with {@link isDraftable} first.
 * @param base - The node's current parameters.
 * @returns The next parameters.
 */
export function toParams(form: ImportForm, base: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const path = form.path.trim();
  const name = form.name.trim();
  const target = form.target === "existing" ? { mode: "existing", task_id: form.taskId } : { mode: "new", name: name === "" ? null : name };
  const sampling = form.sampling === "every_nth" ? { by: "every_nth", n: wholeNumber(form.everyNth) ?? 1 } : { by: "time", fps: decimalNumber(form.fps) ?? DEFAULT_FPS };
  const jobSize = form.target === "new" ? (wholeNumber(form.jobSize) ?? DEFAULT_JOB_SIZE) : (base.job_size ?? DEFAULT_JOB_SIZE);
  return { ...base, source_path: path === "" ? null : path, target, job_size: jobSize, sampling, frame_format: form.frameFormat, output: form.output, predict_only: form.predictOnly };
}

/**
 * Reads an object field of the parameters.
 * @param value - The field.
 * @returns The object, or an empty one.
 */
function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/**
 * Turns the node's parameters into the form; a missing or odd value takes its default.
 * @param params - The node's parameters.
 * @returns The form.
 */
export function fromParams(params: Readonly<Record<string, unknown>>): ImportForm {
  const target = record(params.target);
  const sampling = record(params.sampling);
  const text = (value: unknown, fallback = ""): string => (typeof value === "string" || typeof value === "number" ? String(value) : fallback);
  return {
    path: text(params.source_path),
    target: target.mode === "existing" ? "existing" : "new",
    name: text(target.name),
    taskId: text(target.task_id),
    jobSize: text(params.job_size, DEFAULT_FORM.jobSize),
    sampling: sampling.by === "every_nth" ? "every_nth" : "time",
    fps: text(sampling.fps, DEFAULT_FORM.fps),
    everyNth: text(sampling.n),
    frameFormat: params.frame_format === "png" ? "png" : "jpg",
    output: params.output === "last_run" ? "last_run" : "all_runs",
    predictOnly: params.predict_only === true,
  };
}

/**
 * Builds the preview request of a valid form, as the block run builds its import (`service.import_spec`).
 * @param form - The form; call {@link validateForm} first.
 * @param taskJobSize - The job size of the existing task, which an import into it uses instead of the form's.
 * @returns The body of the preview route.
 */
export function toPreviewRequest(form: ImportForm, taskJobSize?: number): ImportRequest {
  const name = form.name.trim();
  const everyNth = form.sampling === "every_nth" ? wholeNumber(form.everyNth) : null;
  return {
    path: form.path.trim(),
    name: form.target === "new" && name !== "" ? name : null,
    job_size: form.target === "existing" ? (taskJobSize ?? DEFAULT_JOB_SIZE) : (wholeNumber(form.jobSize) ?? DEFAULT_JOB_SIZE),
    recursive: true,
    target_fps: form.sampling === "time" ? (decimalNumber(form.fps) ?? DEFAULT_FPS) : DEFAULT_FPS,
    every_nth: everyNth,
    max_frames: null,
    frame_format: form.frameFormat,
    near_duplicate_distance: 4,
  };
}

/**
 * Finds the form field an error of the API is about: `path_unsafe` and `task_not_found` name theirs, other coded errors
 * carry a `field` param, and a `validation_error` lists its problems with their location.
 * @param error - The error.
 * @returns The field, or `null` when the error is not about one field.
 */
export function fieldOfError(error: unknown): ImportField | null {
  if (!(error instanceof ApiError)) {
    return null;
  }
  if (error.code === "path_unsafe" || error.code === "import_no_source") {
    return "path";
  }
  if (error.code === "task_not_found") {
    return "taskId";
  }
  const named = error.params.field;
  if (typeof named === "string") {
    return SERVER_FIELDS[named] ?? SERVER_FIELDS[named.replace(/^params\./, "")] ?? null;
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
 * @param error - The error of the preview or the run.
 * @returns The errors (empty when the error is not about a field).
 */
export function serverFieldErrors(error: unknown): FieldErrors {
  const field = fieldOfError(error);
  if (field === null) {
    return {};
  }
  return { [field]: error instanceof ApiError && error.code === "path_unsafe" ? "pathUnsafe" : "server" };
}
