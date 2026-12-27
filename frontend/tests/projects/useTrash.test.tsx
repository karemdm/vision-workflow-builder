import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_QUERY } from "../../src/projects/list/listQuery";
import { useProjectList } from "../../src/projects/list/useProjectList";
import { useDeleteImpact, useMoveToTrash, useRestoreProject } from "../../src/projects/useTrash";
import { installFakeApi, requests } from "../helpers/api";
import { Providers } from "../helpers/render";
import { project, projectPage, summary } from "../helpers/projects";
import { impact } from "../helpers/settings";

describe("useTrash", () => {
  it("reads the delete impact of a project", async () => {
    installFakeApi(() => impact({ runs: 3 }));
    const { result } = renderHook(() => useDeleteImpact("p1"), { wrapper: Providers });
    await waitFor(() => expect(result.current.data?.runs).toBe(3));
  });

  it.each([
    ["moves to the trash", useMoveToTrash, "/api/v1/projects/p1/trash"],
    ["restores", useRestoreProject, "/api/v1/projects/p1/restore"],
  ])("%s and then reloads the lists", async (_name, hook, path) => {
    installFakeApi((request) => (request.method === "GET" ? projectPage([summary()]) : project()));
    const { result } = renderHook(() => ({ list: useProjectList(DEFAULT_QUERY), action: hook() }), { wrapper: Providers });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    result.current.action.mutate("p1");
    await waitFor(() => expect(requests.filter((request) => request.method === "GET")).toHaveLength(2));
    expect(requests.find((request) => request.method === "POST")?.url.pathname).toBe(path);
  });
});
