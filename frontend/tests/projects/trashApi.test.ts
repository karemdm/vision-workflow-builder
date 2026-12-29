import { beforeEach, describe, it, expect } from "vitest";
import { deleteProjectForGood, emptyTrash, getDeleteImpact, getTrashTotals, listTrash, moveProjectToTrash, restoreProject } from "../../src/projects/trashApi";
import { installFakeApi, requests } from "../helpers/api";
import { project } from "../helpers/projects";

describe("trashApi", () => {
  beforeEach(() => installFakeApi(() => project()));

  it.each([
    ["reads the delete impact", () => getDeleteImpact("p 1"), "GET", "/api/v1/projects/p%201/delete-impact"],
    ["moves to the trash", () => moveProjectToTrash("p1"), "POST", "/api/v1/projects/p1/trash"],
    ["restores", () => restoreProject("p1"), "POST", "/api/v1/projects/p1/restore"],
    ["deletes for good", () => deleteProjectForGood("p 1"), "DELETE", "/api/v1/projects/p%201"],
    ["empties the trash", () => emptyTrash(), "POST", "/api/v1/trash/empty"],
  ])("%s", async (_name, call, method, path) => {
    await call();
    expect(requests[0]).toMatchObject({ method });
    expect(requests[0]?.url.pathname).toBe(path);
  });

  it("restores under a new name by sending it", async () => {
    await restoreProject("p1", "Old (2)");
    expect(requests[0]?.body).toEqual({ name: "Old (2)" });
  });

  it("lists a page of the trash with the cursor and the limit", async () => {
    await listTrash("abc", 20);
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual({ cursor: "abc", limit: "20" });
  });

  it("reads the totals of the whole trash with one summary call", async () => {
    installFakeApi(() => ({ projects: 3, bytes: 157 }));
    expect(await getTrashTotals()).toEqual({ count: 3, bytes: 157 });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.url.pathname).toBe("/api/v1/trash/summary");
  });
});
