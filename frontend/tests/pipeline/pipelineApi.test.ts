import { describe, expect, it } from "vitest";
import { ApiError } from "../../src/api/client";
import {
  PIPELINE_VERSION_LIST_LIMIT,
  getPipelineVersion,
  listPipelineBlocks,
  listPipelineVersions,
  pipelineConflict,
  savePipelineVersion,
  validatePipeline,
} from "../../src/pipeline/pipelineApi";
import { installFakeApi, requests } from "../helpers/api";
import { IMPORT_PREDICT, PIPELINE_BLOCKS, installPipelineApi, pipelineVersion, pipelineVersionPage } from "../helpers/pipeline";

describe("pipelineApi", () => {
  it("loads the canvas block catalogue", async () => {
    installPipelineApi();
    expect(await listPipelineBlocks()).toEqual(PIPELINE_BLOCKS);
    expect(requests[0]?.url.pathname).toBe("/api/v1/blocks/pipeline");
  });

  it("lists the newest versions first", async () => {
    installPipelineApi({ list: pipelineVersionPage(2, 1) });
    const page = await listPipelineVersions("a b");
    expect(page.items.map((item) => item.number)).toEqual([2, 1]);
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/a%20b/pipeline/versions");
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual({ sort: "number", order: "desc", limit: String(PIPELINE_VERSION_LIST_LIMIT) });
  });

  it.each([
    [null, "/api/v1/projects/demo/pipeline/versions/latest"],
    [3, "/api/v1/projects/demo/pipeline/versions/3"],
  ])("loads version %s", async (number, path) => {
    installPipelineApi({ versions: { latest: pipelineVersion(4), "3": pipelineVersion(3) } });
    expect((await getPipelineVersion("demo", number)).number).toBe(number ?? 4);
    expect(requests[0]?.url.pathname).toBe(path);
  });

  it.each([
    [201, true],
    [200, false],
  ])("saves a version with its base and tells a %s answer apart", async (status, created) => {
    installFakeApi(() => Response.json(pipelineVersion(4), { status }));
    const body = { document: IMPORT_PREDICT, note: "first", base_number: 3 };
    expect(await savePipelineVersion("demo", body)).toEqual({ version: pipelineVersion(4), created });
    expect(requests[0]).toMatchObject({ method: "POST", body });
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/demo/pipeline/versions");
  });

  it("checks a draft without saving it", async () => {
    const check = { valid: false, issues: [{ code: "pipeline_cycle", message: "loop" }] };
    installFakeApi(() => check);
    expect(await validatePipeline("demo", IMPORT_PREDICT)).toEqual(check);
    expect(requests[0]).toMatchObject({ method: "POST", body: { document: IMPORT_PREDICT } });
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/demo/pipeline/validate");
  });
});

describe("pipelineConflict", () => {
  it.each([
    ["a conflict with its latest number", new ApiError(409, "pipeline_version_conflict", "", { latest_number: 5 }), { latestNumber: 5 }],
    ["a conflict with no version left", new ApiError(409, "pipeline_version_conflict", "", { latest_number: null }), { latestNumber: null }],
    ["another refusal", new ApiError(422, "pipeline_invalid", ""), null],
    ["an error that is not from the API", new Error("boom"), null],
  ])("reads %s", (_case, error, expected) => {
    expect(pipelineConflict(error)).toEqual(expected);
  });
});
