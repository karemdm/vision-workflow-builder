import { beforeEach, describe, expect, it } from "vitest";
import {
  createProject,
  getProject,
  listProjects,
  renameProject,
  saveClasses,
  setProjectArchived,
} from "../../src/projects/projectsApi";
import { installFakeApi, requests } from "../helpers/api";
import { project, projectPage } from "../helpers/projects";

describe("projectsApi", () => {
  beforeEach(() => installFakeApi(() => projectPage([project()])));

  it("lists with sort, order, archived flag, limit and cursor", async () => {
    await listProjects({ sort: "name", order: "asc", archived: true, cursor: "c1" }, 5);
    expect(Object.fromEntries(requests[0]?.url.searchParams ?? [])).toEqual({
      sort: "name",
      order: "asc",
      include_archived: "true",
      limit: "5",
      cursor: "c1",
    });
  });

  it("leaves the cursor out on the first page", async () => {
    await listProjects({ sort: "created_at", order: "desc", archived: false, cursor: null });
    expect(requests[0]?.url.searchParams.has("cursor")).toBe(false);
  });

  it.each([
    ["loads one", () => getProject("p 1"), "GET", "/api/v1/projects/p%201", undefined],
    ["creates", () => createProject("A"), "POST", "/api/v1/projects", { name: "A" }],
    ["creates with a description", () => createProject("A", "About A"), "POST", "/api/v1/projects", { name: "A", description: "About A" }],
    ["renames", () => renameProject("p 1", "B"), "PATCH", "/api/v1/projects/p%201", { name: "B" }],
    ["archives", () => setProjectArchived("p1", true), "POST", "/api/v1/projects/p1/archive", undefined],
    ["unarchives", () => setProjectArchived("p1", false), "POST", "/api/v1/projects/p1/unarchive", undefined],
    ["saves classes", () => saveClasses("p1", [{ name: "car" }]), "PUT", "/api/v1/projects/p1/classes", { classes: [{ name: "car" }] }],
  ])("%s", async (_name, call, method, path, body) => {
    await call();
    expect(requests[0]).toMatchObject({ method, body });
    expect(requests[0]?.url.pathname).toBe(path);
  });
});
