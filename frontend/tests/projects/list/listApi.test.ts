import { beforeEach, describe, expect, it } from "vitest";
import { getProjectSummary, isPipelineWord, listProjects } from "../../../src/projects/list/listApi";
import { DEFAULT_QUERY } from "../../../src/projects/list/listQuery";
import { installFakeApi, requests } from "../../helpers/api";
import { projectPage, summary } from "../../helpers/projects";

describe("listApi", () => {
  beforeEach(() => installFakeApi(() => projectPage([summary()])));

  it("lists with search, state, sort, order, limit and cursor", async () => {
    await listProjects({ q: "street", state: "failed", sort: "name", order: "asc", cursor: "c1" }, 5);
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual({
      q: "street",
      state: "failed",
      sort: "name",
      order: "asc",
      limit: "5",
      cursor: "c1",
    });
  });

  it("leaves an empty search and the first cursor out, and pages by 50", async () => {
    await listProjects(DEFAULT_QUERY);
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual({ state: "active", sort: "updated_at", order: "desc", limit: "50" });
  });

  it("finds one project's summary by its id among every lifecycle, or null when the list does not hold it", async () => {
    installFakeApi(() => projectPage([summary({ id: "p10" }), summary({ id: "p1", name: "Mine" })]));
    expect((await getProjectSummary("p1"))?.name).toBe("Mine");
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toMatchObject({ q: "p1", state: "all" });
    expect(await getProjectSummary("p2")).toBeNull();
  });

  it("tells a pipeline word from a lifecycle", () => {
    expect(isPipelineWord("needs_run")).toBe(true);
    expect(isPipelineWord("archived")).toBe(false);
  });
});
