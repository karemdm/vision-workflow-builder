import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DEFAULT_QUERY } from "../../../src/projects/list/listQuery";
import { listKey, useProjectList } from "../../../src/projects/list/useProjectList";
import { projectKeys } from "../../../src/projects/useProjects";
import { installFakeApi, requests } from "../../helpers/api";
import { Providers } from "../../helpers/render";
import { envelope, projectPage, summary } from "../../helpers/projects";

describe("useProjectList", () => {
  it("keys each list state apart, below the key every change invalidates", () => {
    expect(listKey(DEFAULT_QUERY)).not.toEqual(listKey({ ...DEFAULT_QUERY, q: "a" }));
    expect(listKey(DEFAULT_QUERY).slice(0, projectKeys.all.length)).toEqual(projectKeys.all);
  });

  it("loads a page, and stays idle when told to wait", async () => {
    installFakeApi(() => projectPage([summary()]));
    const { result } = renderHook(() => ({ now: useProjectList(DEFAULT_QUERY), later: useProjectList({ ...DEFAULT_QUERY, q: "x" }, { enabled: false }) }), { wrapper: Providers });
    await waitFor(() => expect(result.current.now.data?.items).toHaveLength(1));
    expect(result.current.later.fetchStatus).toBe("idle");
  });

  it("does not retry a refused request", async () => {
    installFakeApi(() => envelope(400, "invalid_cursor"));
    const { result } = renderHook(() => useProjectList(DEFAULT_QUERY), { wrapper: Providers });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(requests).toHaveLength(1);
  });
});
