import type { TFunction } from "i18next";
import { describe, expect, it } from "vitest";
import { describeError } from "../../src/projects/apiErrors";
import { apiError } from "../helpers/projects";

/** A translation function that shows the key and its values. */
const t = ((key: string, values?: Record<string, unknown>) => `${key}${values === undefined ? "" : JSON.stringify(values)}`) as unknown as TFunction;

describe("describeError", () => {
  it.each([
    [apiError(409, "project_name_taken", { name: "A" }), "name", 'projects.errors.nameTaken{"name":"A"}'],
    [apiError(409, "class_name_taken", { name: "car" }), "classes", 'projects.errors.classTaken{"name":"car"}'],
    [apiError(409, "project_archived"), null, "projects.errors.archived"],
    [apiError(404, "project_not_found"), null, "projects.errors.notFound"],
    [apiError(409, "activity_running"), null, "projects.errors.activityRunning"],
    [apiError(409, "project_name_taken", { name: "A", suggestion: "A (2)" }), "name", 'projects.errors.nameTakenSuggestion{"name":"A","suggestion":"A (2)"}'],
    [apiError(409, "project_not_in_trash"), null, "projects.errors.notInTrash"],
    [apiError(409, "project_purge_pending"), null, "projects.errors.purgePending"],
    [apiError(0, "network_error"), null, "projects.errors.network"],
    [apiError(400, "validation_error", { field: "name" }), "name", "projects.errors.nameInvalid"],
    [apiError(400, "validation_error", { field: "name", max: 200 }), "name", 'projects.errors.nameTooLong{"max":200}'],
    [apiError(422, "validation_error", { errors: [{ loc: ["body", "name"] }] }), "name", "projects.errors.nameInvalid"],
    [apiError(422, "validation_error", { errors: [{ loc: ["body", "other"] }, "x"] }), null, "projects.errors.generic"],
    [apiError(500, "boom"), null, "projects.errors.generic"],
    [new Error("x"), null, "projects.errors.generic"],
    [apiError(422, "validation_error", { errors: [{ loc: ["body", "classes", 0, "name"] }] }), "classes", "projects.errors.classInvalid"],
    [apiError(422, "http_422"), null, "projects.errors.generic"],
  ])("describes %j", (error, field, message) => {
    expect(describeError(error, t)).toEqual({ field, message });
  });

  it.each([
    [apiError(400, "validation_error", { field: "name", max: 200 }), 'projects.errors.classTooLong{"max":200}'],
    [apiError(400, "validation_error", { field: "name" }), "projects.errors.classInvalid"],
    [apiError(422, "http_422", { errors: [{ loc: ["body", "classes", 1, "name"] }] }), "projects.errors.classInvalid"],
  ])("never shows a problem of the classes call as a project-name error: %j", (error, message) => {
    expect(describeError(error, t, "classes")).toEqual({ field: "classes", message });
  });

  it("words activity_running for the trash actions, not for moving a project to the trash", () => {
    expect(describeError(apiError(409, "activity_running"), t, "trash")).toEqual({ field: null, message: "projects.errors.purgeBusy" });
  });
});
