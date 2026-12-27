import { beforeEach, describe, it, expect } from "vitest";
import { getDeleteImpact, moveProjectToTrash, restoreProject } from "../../src/projects/trashApi";
import { installFakeApi, requests } from "../helpers/api";
import { project } from "../helpers/projects";

describe("trashApi", () => {
  beforeEach(() => installFakeApi(() => project()));

  it.each([
    ["reads the delete impact", () => getDeleteImpact("p 1"), "GET", "/api/v1/projects/p%201/delete-impact"],
    ["moves to the trash", () => moveProjectToTrash("p1"), "POST", "/api/v1/projects/p1/trash"],
    ["restores", () => restoreProject("p1"), "POST", "/api/v1/projects/p1/restore"],
  ])("%s", async (_name, call, method, path) => {
    await call();
    expect(requests[0]).toMatchObject({ method });
    expect(requests[0]?.url.pathname).toBe(path);
  });
});
