import { describe, expect, it } from "vitest";
import {
  DRAFT_STORAGE_KEY,
  MAX_DESCRIPTION_LENGTH,
  checkDraft,
  draftFrom,
  emptyDraft,
  isDraftEmpty,
  loadDraft,
  saveDraft,
  type DraftStorage,
} from "../../../src/projects/new/newProjectDraft";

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

describe("newProjectDraft", () => {
  it("an empty draft is empty, any text makes it worth keeping", () => {
    expect(isDraftEmpty(emptyDraft())).toBe(true);
    expect(isDraftEmpty({ ...emptyDraft(), name: "  " })).toBe(true);
    expect(isDraftEmpty({ ...emptyDraft(), description: "d" })).toBe(false);
  });

  it("saves a draft, reads it back and forgets it when it becomes empty", () => {
    const storage = memory();
    const draft = { name: "Cars", description: "d" };
    saveDraft(storage, draft);
    expect(loadDraft(storage)).toEqual(draft);
    saveDraft(storage, emptyDraft());
    expect(storage.data[DRAFT_STORAGE_KEY]).toBeUndefined();
  });

  it("drops what does not fit when rebuilding a stored draft, such as the fields of an older version", () => {
    expect(draftFrom({ name: 3, description: "x", template: "blank", classes: [{ name: "a" }], projectId: "p9" })).toEqual({ name: "", description: "x" });
    expect(draftFrom("text")).toEqual(emptyDraft());
  });

  it("loads an empty draft when storage is empty, broken or throws", () => {
    expect(loadDraft(memory())).toEqual(emptyDraft());
    expect(loadDraft(memory({ [DRAFT_STORAGE_KEY]: "{" }))).toEqual(emptyDraft());
    const throwing: DraftStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadDraft(throwing)).toEqual(emptyDraft());
    expect(() => saveDraft(throwing, { ...emptyDraft(), name: "x" })).not.toThrow();
  });

  it.each([
    [{ name: "" }, { name: "nameEmpty", description: null }],
    [{ name: "x".repeat(201) }, { name: "nameTooLong", description: null }],
    [{ name: "ok", description: "d".repeat(MAX_DESCRIPTION_LENGTH + 1) }, { name: null, description: "descriptionTooLong" }],
    [{ name: " ok ", description: "d".repeat(MAX_DESCRIPTION_LENGTH) }, { name: null, description: null }],
  ])("checks %j", (change, expected) => {
    expect(checkDraft({ ...emptyDraft(), ...change })).toEqual(expected);
  });
});
