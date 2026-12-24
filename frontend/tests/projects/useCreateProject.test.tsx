import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useCreateProject } from "../../src/projects/useCreateProject";
import { emptyDraft } from "../../src/projects/wizardDraft";
import { installFakeApi, requests } from "../helpers/api";
import { Providers } from "../helpers/render";
import { envelope, is, project } from "../helpers/projects";

const draft = { ...emptyDraft(), name: " Cars ", classes: [{ key: "a", name: " car " }] };

describe("useCreateProject", () => {
  it("creates the project and then saves its trimmed classes", async () => {
    installFakeApi((request) => (is(request, "POST", "/projects") ? project() : []));
    const { result } = renderHook(() => useCreateProject(), { wrapper: Providers });
    act(() => result.current.mutation.mutate({ draft, existing: null }));
    await waitFor(() => expect(result.current.mutation.isSuccess).toBe(true));
    expect(requests.map((request) => [request.method, request.url.pathname, request.body])).toEqual([
      ["POST", "/api/v1/projects", { name: "Cars" }],
      ["PUT", "/api/v1/projects/p1/classes", { classes: [{ name: "car" }] }],
    ]);
  });

  it("skips the classes call when there are none", async () => {
    installFakeApi(() => project());
    const { result } = renderHook(() => useCreateProject(), { wrapper: Providers });
    act(() => result.current.mutation.mutate({ draft: { ...draft, classes: [] }, existing: null }));
    await waitFor(() => expect(result.current.mutation.isSuccess).toBe(true));
    expect(requests).toHaveLength(1);
  });

  it("keeps the created project when the classes fail, and a retry only saves the classes", async () => {
    installFakeApi((request) => (is(request, "POST", "/projects") ? project() : envelope(409, "class_name_taken", { name: "car" })));
    const { result } = renderHook(() => useCreateProject(), { wrapper: Providers });
    act(() => result.current.mutation.mutate({ draft, existing: null }));
    await waitFor(() => expect(result.current.mutation.isError).toBe(true));
    expect(result.current.created).toEqual(project());
    act(() => result.current.mutation.mutate({ draft, existing: result.current.created }));
    await waitFor(() => expect(requests).toHaveLength(3));
    expect(requests.filter((request) => request.method === "POST")).toHaveLength(1);
  });
});
