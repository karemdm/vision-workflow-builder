import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_QUERY } from "../../src/projects/list/listQuery";
import { useProjectList } from "../../src/projects/list/useProjectList";
import { useDeleteForGood, useDeleteImpact, useEmptyTrash, useMoveToTrash, useRestoreProject, useTrashCount, useTrashList, useTrashTotals } from "../../src/projects/useTrash";
import { installFakeApi, requests } from "../helpers/api";
import { Providers } from "../helpers/render";
import { project, projectPage, summary, trashed, trashSummary } from "../helpers/projects";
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

  it("restores under a chosen name", async () => {
    installFakeApi(() => project());
    const { result } = renderHook(() => useRestoreProject(), { wrapper: Providers });
    result.current.mutate({ id: "p1", name: "Other" });
    await waitFor(() => expect(requests[0]?.body).toEqual({ name: "Other" }));
  });

  it.each([
    ["deletes for good", useDeleteForGood, "DELETE", "/api/v1/projects/p1"],
    ["empties", useEmptyTrash, "POST", "/api/v1/trash/empty"],
  ])("%s and then reloads the trash", async (_name, hook, method, path) => {
    installFakeApi((request) => (request.method === "GET" ? projectPage([trashed()]) : new Response(null, { status: 204 })));
    const { result } = renderHook(() => ({ list: useTrashList(null), action: hook() }), { wrapper: Providers });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    result.current.action.mutate("p1" as never);
    await waitFor(() => expect(requests.filter((request) => request.method === "GET")).toHaveLength(2));
    expect(requests.find((request) => request.method === method)?.url.pathname).toBe(path);
  });

  it("reads the count and the totals of the trash", async () => {
    installFakeApi((request) => (request.url.pathname.endsWith("/trash/summary") ? trashSummary([trashed({ bytes: 9 })]) : projectPage([trashed({ bytes: 9 })], { total: 4 })));
    const { result } = renderHook(() => ({ count: useTrashCount(), totals: useTrashTotals() }), { wrapper: Providers });
    await waitFor(() => expect(result.current.count.data?.total).toBe(4));
    await waitFor(() => expect(result.current.totals.data).toEqual({ count: 1, bytes: 9 }));
  });
});
