import { describe, expect, it } from "vitest";
import { ApiError } from "../../../src/api/client";
import {
  DEFAULT_FORM,
  LIMITS,
  fieldOfError,
  fromParams,
  isDraftable,
  serverFieldErrors,
  stepOf,
  toParams,
  toPreviewRequest,
  validateForm,
  type ImportForm,
} from "../../../src/blocks/import_data/importForm";

/** The defaults with a path and some changes. */
const form = (change: Partial<ImportForm> = {}): ImportForm => ({ ...DEFAULT_FORM, path: "/d", ...change });

describe("validateForm", () => {
  it("accepts the defaults once there is a path", () => {
    expect(validateForm(form())).toEqual({});
  });

  it.each([
    [{ path: " " }, { path: "required" }],
    [{ path: "x".repeat(LIMITS.path + 1) }, { path: "tooLong" }],
    [{ name: "n".repeat(LIMITS.name + 1) }, { name: "tooLong" }],
    [{ jobSize: "" }, { jobSize: "required" }],
    [{ jobSize: "1.5" }, { jobSize: "integer" }],
    [{ jobSize: "0" }, { jobSize: "positive" }],
    [{ jobSize: String(LIMITS.jobSize + 1) }, { jobSize: "max" }],
    [{ fps: "" }, { fps: "required" }],
    [{ fps: "0" }, { fps: "positive" }],
    [{ fps: "x" }, { fps: "positive" }],
    [{ fps: "1000,5" }, { fps: "max" }],
    [{ sampling: "every_nth" as const, everyNth: "" }, { everyNth: "required" }],
    [{ sampling: "every_nth" as const, everyNth: "2.5" }, { everyNth: "integer" }],
    [{ target: "existing" as const, taskId: "" }, { taskId: "required" }],
  ])("%j gives %j", (change, expected) => {
    expect(validateForm(form(change))).toEqual(expected);
  });

  it("checks only the fields that apply", () => {
    expect(validateForm(form({ target: "existing", taskId: "t1", jobSize: "", name: "n".repeat(500) }))).toEqual({});
    expect(validateForm(form({ sampling: "every_nth", everyNth: "5", fps: "" }))).toEqual({});
  });
});

describe("isDraftable", () => {
  it.each([
    [{}, true],
    [{ path: "required" as const }, true],
    [{ path: "tooLong" as const }, false],
    [{ jobSize: "max" as const }, false],
  ])("%j gives %s", (errors, expected) => {
    expect(isDraftable(errors)).toBe(expected);
  });
});

describe("toParams and fromParams", () => {
  it("writes the block parameters of the contract, keeping the fields the form does not show", () => {
    const params = toParams(form({ name: " Site A ", fps: "2,5" }), { adopted: true });
    expect(params).toEqual({
      adopted: true,
      source_path: "/d",
      target: { mode: "new", name: "Site A" },
      job_size: 50,
      sampling: { by: "time", fps: 2.5 },
      frame_format: "jpg",
      output: "all_runs",
      predict_only: false,
    });
  });

  it("writes an existing task with every Nth frame, keeping the node's job size", () => {
    const params = toParams(form({ path: "", target: "existing", taskId: "t1", sampling: "every_nth", everyNth: "5", frameFormat: "png", output: "last_run", predictOnly: true }), { job_size: 20 });
    expect(params).toMatchObject({ source_path: null, target: { mode: "existing", task_id: "t1" }, job_size: 20, sampling: { by: "every_nth", n: 5 }, frame_format: "png", output: "last_run", predict_only: true });
  });

  it("reads the parameters back into the same form", () => {
    const edited = form({ target: "existing", taskId: "t1", sampling: "every_nth", everyNth: "5", frameFormat: "png", output: "last_run", predictOnly: true });
    expect(fromParams(toParams(edited, { job_size: 50 }))).toEqual(edited);
  });

  it("gives the defaults for missing or odd values", () => {
    expect(fromParams({ target: [], sampling: null, job_size: { x: 1 }, predict_only: "yes" })).toEqual(DEFAULT_FORM);
  });
});

describe("toPreviewRequest", () => {
  it("previews what the block run imports", () => {
    expect(toPreviewRequest(form({ name: "A" }))).toEqual({
      path: "/d",
      name: "A",
      job_size: 50,
      recursive: true,
      target_fps: 1,
      every_nth: null,
      max_frames: null,
      frame_format: "jpg",
      near_duplicate_distance: 4,
    });
  });

  it("uses the existing task's job size and no name, and every Nth frame", () => {
    expect(toPreviewRequest(form({ target: "existing", taskId: "t1", name: "ignored", sampling: "every_nth", everyNth: "3" }), 25)).toMatchObject({ name: null, job_size: 25, every_nth: 3, target_fps: 1 });
  });
});

describe("stepOf", () => {
  it.each([
    ["path", "source"],
    ["taskId", "settings"],
    ["fps", "settings"],
  ] as const)("puts %s on %s", (field, step) => {
    expect(stepOf(field)).toBe(step);
  });
});

describe("fieldOfError and serverFieldErrors", () => {
  it.each([
    [new ApiError(400, "path_unsafe", "x"), "path", { path: "pathUnsafe" }],
    [new ApiError(409, "import_no_source", "x"), "path", { path: "server" }],
    [new ApiError(404, "task_not_found", "x"), "taskId", { taskId: "server" }],
    [new ApiError(400, "validation_error", "x", { field: "sampling.fps" }), "fps", { fps: "server" }],
    [new ApiError(400, "validation_error", "x", { field: "params.target.task_id" }), "taskId", { taskId: "server" }],
    [new ApiError(400, "validation_error", "x", { field: "predict_only" }), "predictOnly", { predictOnly: "server" }],
    [new ApiError(422, "validation_error", "x", { errors: [{ loc: ["body", "job_size"] }] }), "jobSize", { jobSize: "server" }],
    [new ApiError(422, "validation_error", "x", { errors: [{ loc: ["body", 3] }] }), null, {}],
    [new ApiError(400, "validation_error", "x", { field: "unknown" }), null, {}],
    [new ApiError(500, "boom", "x"), null, {}],
    [new Error("plain"), null, {}],
  ])("reads %s", (error, field, errors) => {
    expect(fieldOfError(error)).toBe(field);
    expect(serverFieldErrors(error)).toEqual(errors);
  });
});
