import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  settingsKey,
  useClasses,
  useDeleteImpact,
  useImportModel,
  useLinkModel,
  useMoveToTrash,
  useProjectModels,
  useSaveClasses,
  useStorage,
  useUnlinkModel,
  useUpdateProject,
} from "../../../src/projects/settings/useSettings";
import { installFakeApi, requests } from "../../helpers/api";
import { Providers } from "../../helpers/render";
import { project, projectClass } from "../../helpers/projects";
import { STORAGE, impact, projectModel } from "../../helpers/settings";

/** Paths of the GET requests so far. */
function reads(): string[] {
  return requests.filter((request) => request.method === "GET").map((request) => request.url.pathname.replace("/api/v1/projects/p1", ""));
}

describe("useSettings", () => {
  it("keys each part of a project apart", () => {
    expect(settingsKey("p1", "classes")).not.toEqual(settingsKey("p1", "models"));
    expect(settingsKey("p1", "classes")).not.toEqual(settingsKey("p2", "classes"));
  });

  it("loads classes, models and storage", async () => {
    installFakeApi((request) => {
      const path = request.url.pathname;
      return path.endsWith("/classes") ? [projectClass()] : path.endsWith("/models") ? [projectModel()] : STORAGE;
    });
    const { result } = renderHook(() => ({ c: useClasses("p1"), m: useProjectModels("p1"), s: useStorage("p1") }), { wrapper: Providers });
    await waitFor(() => expect(result.current.s.data).toEqual(STORAGE));
    expect(result.current.c.data).toHaveLength(1);
    expect(result.current.m.data?.[0]?.name).toBe("Detector");
  });

  it("loads the impact only when asked", async () => {
    installFakeApi(() => impact());
    const { result, rerender } = renderHook(({ on }) => useDeleteImpact("p1", on), { wrapper: Providers, initialProps: { on: false } });
    expect(result.current.fetchStatus).toBe("idle");
    rerender({ on: true });
    await waitFor(() => expect(result.current.data?.tasks).toBe(2));
  });

  it("reloads the classes after a save, even a failed one", async () => {
    installFakeApi((request) => (request.method === "PUT" ? Response.json({ code: "x", detail: "x", params: {} }, { status: 409 }) : []));
    const { result } = renderHook(() => ({ list: useClasses("p1"), save: useSaveClasses("p1") }), { wrapper: Providers });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    result.current.save.mutate([{ name: "car" }]);
    await waitFor(() => expect(reads()).toEqual(["/classes", "/classes"]));
  });

  it.each([
    ["unlinks", () => useUnlinkModel("p1"), "m1", "DELETE"],
    ["links again", () => useLinkModel("p1"), "m1", "PUT"],
    ["imports", () => useImportModel("p1"), { path: "a.onnx", name: "" }, "POST"],
  ] as const)("%s a model and reloads the models", async (_name, hook, variable, method) => {
    installFakeApi((request) => (request.method === "GET" ? [] : request.method === "DELETE" ? new Response(null, { status: 204 }) : projectModel()));
    const { result } = renderHook(() => ({ list: useProjectModels("p1"), act: hook() }), { wrapper: Providers });
    await waitFor(() => expect(result.current.list.isSuccess).toBe(true));
    (result.current.act.mutate as (value: unknown) => void)(variable);
    await waitFor(() => expect(reads()).toEqual(["/models", "/models"]));
    expect(requests.some((request) => request.method === method)).toBe(true);
  });

  it("updates the project and moves it to the trash", async () => {
    installFakeApi(() => project());
    const { result } = renderHook(() => ({ update: useUpdateProject("p1"), trash: useMoveToTrash("p1") }), { wrapper: Providers });
    result.current.update.mutate({ name: "Dock" });
    result.current.trash.mutate();
    await waitFor(() => expect(requests.map((request) => request.url.pathname)).toEqual(["/api/v1/projects/p1", "/api/v1/projects/p1/trash"]));
    expect(requests[0]?.body).toEqual({ name: "Dock" });
  });
});
