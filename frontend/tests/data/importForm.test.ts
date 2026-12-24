import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/api/client";
import {
  DEFAULT_FORM,
  clearForm,
  fieldOfError,
  loadForm,
  saveForm,
  serverFieldErrors,
  stepOf,
  toRequest,
  validateForm,
} from "../../src/data/importForm";

/** A storage backed by a map. */
function memory(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  } as Storage;
}

describe("validateForm", () => {
  it("accepts the defaults once there is a path", () => {
    expect(validateForm({ ...DEFAULT_FORM, path: "/data" })).toEqual({});
  });

  it.each([
    [{ path: " " }, { path: "required" }],
    [{ path: "/d", jobSize: "" }, { jobSize: "required" }],
    [{ path: "/d", jobSize: "1.5" }, { jobSize: "integer" }],
    [{ path: "/d", jobSize: "0" }, { jobSize: "positive" }],
    [{ path: "/d", targetFps: "" }, { targetFps: "required" }],
    [{ path: "/d", targetFps: "0" }, { targetFps: "positive" }],
    [{ path: "/d", everyNth: "x" }, { everyNth: "integer" }],
    [{ path: "/d", maxFrames: "0" }, { maxFrames: "positive" }],
    [{ path: "/d", nearDuplicateDistance: "" }, { nearDuplicateDistance: "required" }],
    [{ path: "/d", nearDuplicateDistance: "a" }, { nearDuplicateDistance: "integer" }],
    [{ path: "/d", nearDuplicateDistance: "-1" }, { nearDuplicateDistance: "nonNegative" }],
  ])("%j gives %j", (change, expected) => {
    expect(validateForm({ ...DEFAULT_FORM, ...change })).toEqual(expected);
  });
});

describe("toRequest", () => {
  it("parses numbers, trims text and turns empty optionals into null", () => {
    expect(toRequest({ ...DEFAULT_FORM, path: " /d ", name: " ", targetFps: "0,5", everyNth: "3" })).toEqual({
      path: "/d",
      name: null,
      job_size: 50,
      recursive: true,
      target_fps: 0.5,
      every_nth: 3,
      max_frames: null,
      frame_format: "jpg",
      near_duplicate_distance: 4,
    });
  });
});

describe("server errors", () => {
  const unsafe = new ApiError(400, "path_unsafe", "x", { field: "path" });
  const invalid = new ApiError(422, "validation_error", "x", { errors: [{ loc: ["body", "job_size"] }] });

  it("finds the field of a coded error and of a validation problem", () => {
    expect(fieldOfError(unsafe)).toBe("path");
    expect(fieldOfError(invalid)).toBe("jobSize");
  });

  it("has no field for other errors", () => {
    expect(fieldOfError(new Error("x"))).toBeNull();
    expect(fieldOfError(new ApiError(409, "project_archived", "x"))).toBeNull();
    expect(fieldOfError(new ApiError(422, "validation_error", "x", { errors: [{ loc: ["body"] }] }))).toBeNull();
    expect(fieldOfError(new ApiError(400, "x", "x", { field: "unknown" }))).toBeNull();
  });

  it("maps them to field errors", () => {
    expect(serverFieldErrors(unsafe)).toEqual({ path: "pathUnsafe" });
    expect(serverFieldErrors(invalid)).toEqual({ jobSize: "server" });
    expect(serverFieldErrors(new Error("x"))).toEqual({});
  });
});

describe("stepOf", () => {
  it("puts the path on Source and every other field on Settings", () => {
    expect([stepOf("path"), stepOf("jobSize")]).toEqual(["source", "settings"]);
  });
});

describe("saved form", () => {
  it("round-trips per project and fills missing fields with defaults", () => {
    const storage = memory();
    saveForm(storage, "demo", { ...DEFAULT_FORM, path: "/d" });
    expect(loadForm(storage, "demo").path).toBe("/d");
    expect(loadForm(storage, "other")).toEqual(DEFAULT_FORM);
    storage.setItem("vwb.import.demo", JSON.stringify({ path: "/x" }));
    expect(loadForm(storage, "demo")).toEqual({ ...DEFAULT_FORM, path: "/x" });
  });

  it("forgets the form", () => {
    const storage = memory();
    saveForm(storage, "demo", { ...DEFAULT_FORM, path: "/d" });
    clearForm(storage, "demo");
    expect(loadForm(storage, "demo")).toEqual(DEFAULT_FORM);
  });

  it("survives broken or unavailable storage", () => {
    const broken = {
      getItem: () => "{not json",
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("denied");
      },
    };
    expect(loadForm(broken, "demo")).toEqual(DEFAULT_FORM);
    expect(() => saveForm(broken, "demo", DEFAULT_FORM)).not.toThrow();
    expect(() => clearForm(broken, "demo")).not.toThrow();
  });

  it("ignores a saved value that is not an object", () => {
    expect(loadForm({ getItem: () => "5" }, "demo")).toEqual(DEFAULT_FORM);
  });
});
