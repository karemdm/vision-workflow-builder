import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../src/api/client";
import { conflictLatest, latestOrNull, versionsAdapter } from "../../../src/graph/state/versions";

describe("conflictLatest", () => {
  it.each([
    [new ApiError(409, "workflow_version_conflict", "", { latest_number: 4 }), 4],
    [new ApiError(409, "workflow_version_conflict", "", {}), null],
    [new ApiError(409, "pipeline_version_conflict", "", { latest_number: 4 }), null],
    [new ApiError(409, "project_archived", ""), null],
    [new Error("boom"), null],
  ])("reads the newest version of a workflow conflict (%s)", (error, latest) => {
    expect(conflictLatest(error, "workflow_version_conflict")).toBe(latest);
  });
});

describe("latestOrNull", () => {
  it("gives null for a project without versions, and passes any other failure on", async () => {
    await expect(latestOrNull(() => Promise.reject(new ApiError(404, "workflow_version_not_found", "")))).resolves.toBeNull();
    await expect(latestOrNull(() => Promise.reject(new ApiError(500, "internal_error", "")))).rejects.toThrow(ApiError);
  });
});

describe("versionsAdapter", () => {
  const version = { id: "v", project_id: "p1", number: 2, content_hash: "h", note: null, created_at: "2026-12-27T10:00:00Z", document: "doc" };
  const calls = {
    load: vi.fn((_projectId: string, number: number | null) => (number === null ? Promise.reject(new ApiError(404, "none", "")) : Promise.resolve(version))),
    save: vi.fn(() => Promise.resolve({ version, created: true })),
    validate: vi.fn(() => Promise.resolve({ valid: true, issues: [] })),
  };
  const specifics = {
    draftKey: (projectId: string) => `k.${projectId}`,
    conflictCode: "pipeline_version_conflict" as const,
    invalidCode: "pipeline_invalid" as const,
    isDocument: (value: unknown): value is string => typeof value === "string",
    saveKey: (projectId: string) => ["x", projectId, "save"],
    cacheSaved: vi.fn(),
  };
  const adapter = versionsAdapter<string>(calls, specifics);

  it("loads the latest version as null without one, and one version by number", async () => {
    expect(await adapter.latest("p1")).toBeNull();
    expect(await adapter.get("p1", 2)).toBe(version);
    expect(calls.load.mock.calls).toEqual([["p1", null], ["p1", 2]]);
  });

  it("saves in the server's shape, with no note as null, and keeps the specifics", async () => {
    await adapter.save("p1", { document: "doc", baseNumber: 3 });
    await adapter.save("p1", { document: "doc", baseNumber: null, note: "n" });
    expect(calls.save.mock.calls).toEqual([
      ["p1", { document: "doc", base_number: 3, note: null }],
      ["p1", { document: "doc", base_number: null, note: "n" }],
    ]);
    await adapter.validate("p1", "doc");
    expect(calls.validate).toHaveBeenCalledWith("p1", "doc");
    expect([adapter.draftKey("p1"), adapter.conflictCode, adapter.invalidCode]).toEqual(["k.p1", "pipeline_version_conflict", "pipeline_invalid"]);
  });
});
