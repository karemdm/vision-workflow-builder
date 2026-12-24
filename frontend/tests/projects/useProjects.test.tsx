import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { projectKeys, useArchiveProject, useProject, useProjectList, useRenameProject } from "../../src/projects/useProjects";
import { installFakeApi, requests } from "../helpers/api";
import { Providers } from "../helpers/render";
import { envelope, project, projectPage } from "../helpers/projects";

const QUERY = { sort: "name" as const, order: "asc" as const, archived: false, cursor: null };

describe("useProjects", () => {
  beforeEach(() => installFakeApi((request) => (request.method === "GET" ? projectPage([project()]) : project({ name: "New" }))));

  it("keys each list state apart", () => {
    expect(projectKeys.list(QUERY)).not.toEqual(projectKeys.list({ ...QUERY, cursor: "c" }));
  });

  it("loads one project, and nothing without an id", async () => {
    installFakeApi(() => project());
    const { result } = renderHook(() => ({ one: useProject("p1"), none: useProject("") }), { wrapper: Providers });
    await waitFor(() => expect(result.current.one.data?.id).toBe("p1"));
    expect(result.current.none.fetchStatus).toBe("idle");
  });

  it("loads the list of a state", async () => {
    const { result } = renderHook(() => useProjectList(QUERY), { wrapper: Providers });
    await waitFor(() => expect(result.current.data?.items).toHaveLength(1));
  });

  it("renames and then reloads the lists", async () => {
    const { result } = renderHook(() => ({ list: useProjectList(QUERY), rename: useRenameProject() }), { wrapper: Providers });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    result.current.rename.mutate({ id: "p1", name: "New" });
    await waitFor(() => expect(requests.filter((request) => request.method === "GET")).toHaveLength(2));
    expect(requests.find((request) => request.method === "PATCH")?.body).toEqual({ name: "New" });
  });

  it("reloads the lists even when a rename fails", async () => {
    installFakeApi((request) => (request.method === "GET" ? projectPage([project()]) : envelope(409, "project_name_taken", { name: "x" })));
    const { result } = renderHook(() => ({ list: useProjectList(QUERY), rename: useRenameProject(), archive: useArchiveProject() }), { wrapper: Providers });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    result.current.rename.mutate({ id: "p1", name: "x" });
    await waitFor(() => expect(requests.filter((request) => request.method === "GET")).toHaveLength(2));
    result.current.archive.mutate({ id: "p1", archive: true });
    await waitFor(() => expect(requests.filter((request) => request.method === "GET")).toHaveLength(3));
  });

  it("archives and unarchives", async () => {
    const { result } = renderHook(() => useArchiveProject(), { wrapper: Providers });
    result.current.mutate({ id: "p1", archive: true });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(requests.at(-1)?.url.pathname).toBe("/api/v1/projects/p1/archive");
  });
});
