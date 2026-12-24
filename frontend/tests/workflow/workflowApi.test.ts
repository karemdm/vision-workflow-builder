import { describe, expect, it } from "vitest";
import { VERSION_LIST_LIMIT, getWorkflowVersion, listBlocks, listWorkflowVersions } from "../../src/workflow/workflowApi";
import { requests } from "../helpers/api";
import { CATALOG, installWorkflowApi, versionPage, workflowVersion } from "../helpers/workflow";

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

  it("loads the block catalog", async () => {
    installWorkflowApi();
    expect(await listBlocks()).toEqual(CATALOG);
    expect(requests[0]?.url.pathname).toBe("/api/v1/blocks");
  });
});
