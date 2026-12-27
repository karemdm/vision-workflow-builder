import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DRAFT_STORAGE_KEY, type DraftStorage } from "../../../src/projects/new/newProjectDraft";
import { useNewProjectDraft } from "../../../src/projects/new/useNewProjectDraft";

/** In-memory storage. */
function memory(initial: Record<string, string> = {}): DraftStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      Reflect.deleteProperty(data, key);
    },
  };
}

describe("useNewProjectDraft", () => {
  it("starts empty, saves every change and forgets the draft on discard", () => {
    const storage = memory();
    const { result } = renderHook(() => useNewProjectDraft(storage));
    expect(result.current.restored).toBe(false);
    act(() => result.current.update({ name: "Cars" }));
    expect(JSON.parse(storage.data[DRAFT_STORAGE_KEY] ?? "{}")).toMatchObject({ name: "Cars" });
    act(() => result.current.discard());
    expect(storage.data[DRAFT_STORAGE_KEY]).toBeUndefined();
    expect(result.current.draft.name).toBe("");
  });

  it("restores a draft from an earlier visit", () => {
    const storage = memory({ [DRAFT_STORAGE_KEY]: JSON.stringify({ name: "Old", description: "d" }) });
    const { result } = renderHook(() => useNewProjectDraft(storage));
    expect(result.current.restored).toBe(true);
    expect(result.current.draft).toEqual({ name: "Old", description: "d" });
  });

  it("discards even when the storage fails", () => {
    const storage: DraftStorage = {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    const { result } = renderHook(() => useNewProjectDraft(storage));
    act(() => result.current.update({ name: "x" }));
    act(() => result.current.discard());
    expect(result.current.draft.name).toBe("");
  });
});
