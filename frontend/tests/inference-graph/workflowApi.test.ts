import { describe, expect, it } from "vitest";
import { VERSION_LIST_LIMIT, getWorkflowVersion, listBlocks, listWorkflowVersions, saveWorkflowVersion, validateWorkflow } from "../../src/inference-graph/workflowApi";
import { installFakeApi, requests } from "../helpers/api";
import { CATALOG, CHAIN, installWorkflowApi, versionPage, workflowVersion } from "../helpers/workflow";

describe("workflowApi", () => {
  it.each([
    [null, "/api/v1/projects/a%20b/workflow/versions/latest"],
    [3, "/api/v1/projects/a%20b/workflow/versions/3"],
  ])("loads version %s", async (number, path) => {
    installWorkflowApi({ versions: { latest: workflowVersion(4), "3": workflowVersion(3) } });
    const version = await getWorkflowVersion("a b", number);
    expect(version.number).toBe(number ?? 4);
    expect(requests[0]?.url.pathname).toBe(path);
  });

  it("lists the newest versions first", async () => {
    installWorkflowApi({ list: versionPage(2, 1) });
    const page = await listWorkflowVersions("demo");
    expect(page.items.map((item) => item.number)).toEqual([2, 1]);
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual({ sort: "number", order: "desc", limit: String(VERSION_LIST_LIMIT) });
  });

  it("checks a document without saving it", async () => {
    installFakeApi(() => ({ valid: true, issues: [] }));
    expect(await validateWorkflow("demo", CHAIN)).toEqual({ valid: true, issues: [] });
    expect(requests[0]).toMatchObject({ method: "POST", body: { document: CHAIN } });
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/demo/workflow/validate");
  });

  it.each([
    [201, true],
    [200, false],
  ])("saves a version with its base and tells a %s answer apart", async (status, created) => {
    installFakeApi(() => Response.json(workflowVersion(4), { status }));
    const body = { document: CHAIN, note: "crop", base_number: 3 };
    expect(await saveWorkflowVersion("demo", body)).toEqual({ version: workflowVersion(4), created });
    expect(requests[0]).toMatchObject({ method: "POST", body });
    expect(requests[0]?.url.pathname).toBe("/api/v1/projects/demo/workflow/versions");
  });

  it("loads the block catalog", async () => {
    installWorkflowApi();
    expect(await listBlocks()).toEqual(CATALOG);
    expect(requests[0]?.url.pathname).toBe("/api/v1/blocks");
  });
});
