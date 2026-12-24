import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useCreateProject } from "../../src/projects/useCreateProject";
import { emptyDraft } from "../../src/projects/wizardDraft";
import { installFakeApi, requests } from "../helpers/api";
import { Providers } from "../helpers/render";
import { envelope, is, project } from "../helpers/projects";

const draft = { ...emptyDraft(), name: " Cars ", classes: [{ key: "a", name: " car " }] };

describe("useCreateProject", () => {
  it("creates the project, reports its id and then saves its trimmed classes", async () => {
    installFakeApi((request) => (is(request, "POST", "/projects") ? project() : []));
    const onCreated = vi.fn();
    const { result } = renderHook(() => useCreateProject(onCreated), { wrapper: Providers });
    act(() => result.current.mutation.mutate({ draft, existingId: null }));
    await waitFor(() => expect(result.current.mutation.isSuccess).toBe(true));
    expect(result.current.mutation.data).toBe("p1");
    expect(onCreated).toHaveBeenCalledWith("p1");
    expect(requests.map((request) => [request.method, request.url.pathname, request.body])).toEqual([
      ["POST", "/api/v1/projects", { name: "Cars" }],
      ["PUT", "/api/v1/projects/p1/classes", { classes: [{ name: "car" }] }],
    ]);
  });

  it("skips the classes call when there are none", async () => {
    installFakeApi(() => project());
    const { result } = renderHook(() => useCreateProject(vi.fn()), { wrapper: Providers });
    act(() => result.current.mutation.mutate({ draft: { ...draft, classes: [] }, existingId: null }));
    await waitFor(() => expect(result.current.mutation.isSuccess).toBe(true));
    expect(requests).toHaveLength(1);
  });

  it("tells which call failed, and a retry with the id only saves the classes", async () => {
    installFakeApi((request) => (is(request, "POST", "/projects") ? project() : envelope(409, "class_name_taken", { name: "car" })));
    const onCreated = vi.fn();
    const { result } = renderHook(() => useCreateProject(onCreated), { wrapper: Providers });
    act(() => result.current.mutation.mutate({ draft, existingId: null }));
    await waitFor(() => expect(result.current.mutation.isError).toBe(true));
    expect(result.current.stage).toBe("classes");
    expect(result.current.stageNow()).toBe("classes");
    act(() => result.current.mutation.mutate({ draft, existingId: "p1" }));
    await waitFor(() => expect(requests).toHaveLength(3));
    expect(requests.filter((request) => request.method === "POST")).toHaveLength(1);
    expect(onCreated).toHaveBeenCalledOnce();
  });

  it("blames the project call when creating it fails", async () => {
    installFakeApi(() => envelope(409, "project_name_taken", { name: "Cars" }));
    const { result } = renderHook(() => useCreateProject(vi.fn()), { wrapper: Providers });
    act(() => result.current.mutation.mutate({ draft, existingId: null }));
    await waitFor(() => expect(result.current.mutation.isError).toBe(true));
    expect(result.current.stage).toBe("project");
  });
});
