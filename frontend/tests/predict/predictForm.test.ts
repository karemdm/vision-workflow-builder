import { describe, expect, it } from "vitest";
import type { TFunction } from "i18next";
import { ApiError } from "../../src/api/client";
import {
  blockReason,
  describeStartError,
  EMPTY_SCOPE,
  hasOutputBlock,
  loadLastScope,
  miniPath,
  requestOf,
  saveLastScope,
  SCOPE_STORAGE_PREFIX,
  scopeReady,
  type ReasonInput,
} from "../../src/predict/predictForm";
import type { BrowserStorage } from "../../src/storage/browserStorage";
import { PREDICT_CATALOG, WITH_OUTPUT, WITHOUT_OUTPUT } from "../helpers/predict";

/** A translation function that gives the default value or the key. */
const t = ((key: string, options?: { defaultValue?: string }) => options?.defaultValue ?? key) as unknown as TFunction;

/** Ready input: nothing blocks Predict. */
const READY: ReasonInput = {
  archived: false,
  versionCount: 2,
  taskCount: 1,
  hasOutput: true,
  scope: { kind: "task", taskId: "t1", jobId: "" },
};

/** Storage over a plain object. */
function storageOf(data: Record<string, string> = {}): BrowserStorage & { data: Record<string, string> } {
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      Reflect.deleteProperty(data, key);
    },
  };
}

describe("predictForm", () => {
  it("finds the Output block and names the blocks in run order", () => {
    expect(hasOutputBlock(WITH_OUTPUT)).toBe(true);
    expect(hasOutputBlock(WITHOUT_OUTPUT)).toBe(false);
    expect(miniPath(WITH_OUTPUT, PREDICT_CATALOG, t)).toEqual(["input", "Keep best", "output"]);
  });

  it.each([
    [{ kind: "task", taskId: "t1", jobId: "" }, true],
    [{ kind: "task", taskId: "", jobId: "" }, false],
    [{ kind: "job", taskId: "t1", jobId: "" }, false],
    [{ kind: "job", taskId: "t1", jobId: "j1" }, true],
  ] as const)("scope %o is ready: %s", (scope, ready) => {
    expect(scopeReady(scope)).toBe(ready);
  });

  it.each([
    ["archived", { archived: true, versionCount: 0 }],
    ["noVersion", { versionCount: 0, taskCount: 0 }],
    ["noItems", { taskCount: 0, hasOutput: false }],
    ["noOutput", { hasOutput: false, scope: EMPTY_SCOPE }],
    ["noScope", { scope: EMPTY_SCOPE }],
    [null, {}],
    [null, { versionCount: null, taskCount: null, hasOutput: null }],
  ] as const)("gives %s first", (reason, overrides) => {
    expect(blockReason({ ...READY, ...overrides })).toBe(reason);
  });

  it("builds the request of a task scope and of a job scope", () => {
    expect(requestOf(READY.scope, 3)).toEqual({ scope: { kind: "task", task_id: "t1" }, version_number: 3 });
    expect(requestOf({ kind: "job", taskId: "t1", jobId: "j1" }, 2)).toEqual({ scope: { kind: "job", job_id: "j1" }, version_number: 2 });
  });

  it.each([
    ["prediction_no_output", { key: "new.noOutput", link: "editor" }],
    ["model_not_found", { key: "new.modelMissing", link: "models" }],
    ["job_not_found", { key: "errors.scopeGone", link: null }],
    ["something_new", { key: "errors.generic", link: null }],
  ])("describes %s", (code, view) => {
    expect(describeStartError(new ApiError(422, code, code))).toEqual(view);
  });

  it("describes a thrown value that is not an API error as generic", () => {
    expect(describeStartError(new Error("boom"))).toEqual({ key: "errors.generic", link: null });
  });

  it("remembers the last scope per project and drops the job of a task scope", () => {
    const storage = storageOf();
    saveLastScope(storage, "demo", { kind: "job", taskId: "t1", jobId: "j1" });
    expect(loadLastScope(storage, "demo")).toEqual({ kind: "job", taskId: "t1", jobId: "j1" });
    expect(loadLastScope(storage, "other")).toEqual(EMPTY_SCOPE);
    storage.data[`${SCOPE_STORAGE_PREFIX}demo`] = JSON.stringify({ kind: "task", taskId: 5, jobId: "j1" });
    expect(loadLastScope(storage, "demo")).toEqual(EMPTY_SCOPE);
  });

  it("survives a broken or blocked storage", () => {
    expect(loadLastScope(storageOf({ [`${SCOPE_STORAGE_PREFIX}demo`]: "{" }), "demo")).toEqual(EMPTY_SCOPE);
    const blocked = { ...storageOf(), setItem: () => { throw new Error("full"); } };
    expect(() => saveLastScope(blocked, "demo", EMPTY_SCOPE)).not.toThrow();
  });
});
