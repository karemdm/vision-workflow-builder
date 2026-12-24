import { describe, expect, it } from "vitest";
import {
  DRAFT_STORAGE_KEY,
  MAX_DESCRIPTION_LENGTH,
  checkDraft,
  classProblems,
  draftFrom,
  emptyDraft,
  isDraftEmpty,
  loadDraft,
  newClassKey,
  saveDraft,
  type DraftStorage,
} from "../../src/projects/wizardDraft";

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

const row = (name: string, key = name) => ({ key, name });

describe("wizardDraft", () => {
  it("an empty draft is empty, any field makes it worth keeping", () => {
    expect(isDraftEmpty(emptyDraft())).toBe(true);
    expect(isDraftEmpty({ ...emptyDraft(), name: "  " })).toBe(true);
    expect(isDraftEmpty({ ...emptyDraft(), template: "blank" })).toBe(false);
    expect(isDraftEmpty({ ...emptyDraft(), classes: [row("")] })).toBe(false);
    expect(isDraftEmpty({ ...emptyDraft(), projectId: "p1" })).toBe(false);
  });

  it("makes different row keys", () => {
    expect(newClassKey()).not.toBe(newClassKey());
  });

  it("saves a draft, reads it back and forgets it when it becomes empty", () => {
    const storage = memory();
    const draft = { name: "Cars", description: "d", template: "detect" as const, classes: [row("car")], projectId: "p1" };
    saveDraft(storage, draft);
    expect(loadDraft(storage)).toEqual(draft);
    saveDraft(storage, emptyDraft());
    expect(storage.data[DRAFT_STORAGE_KEY]).toBeUndefined();
  });

  it("drops what does not fit when rebuilding a stored draft", () => {
    const draft = draftFrom({ name: 3, description: "x", template: "nope", classes: [{ name: "a", key: "k" }, { name: 5 }, "z"] });
    expect(draft).toMatchObject({ name: "", description: "x", template: null });
    expect(draft.classes).toEqual([{ key: "k", name: "a" }]);
    expect(draftFrom({ classes: [{ name: "b" }] }).classes[0]?.key).toMatch(/^c/);
    expect(draftFrom("text")).toEqual(emptyDraft());
    expect(draftFrom({ projectId: "p9" }).projectId).toBe("p9");
    expect(draftFrom({ projectId: 9 }).projectId).toBeNull();
    expect(draftFrom({ projectId: "" }).projectId).toBeNull();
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

  it("finds blank, too long and repeated class names, ignoring case and spaces", () => {
    expect(classProblems([row("car"), row(" "), row("Car ", "k3"), row("bus")])).toEqual([null, "classEmpty", "classTwice", null]);
    expect(classProblems([row("x".repeat(200)), row(` ${"y".repeat(201)} `)])).toEqual([null, "classTooLong"]);
  });

  it.each([
    [{ name: "" }, { name: "nameEmpty", description: null, classes: null }],
    [{ name: "x".repeat(201) }, { name: "nameTooLong", description: null, classes: null }],
    [{ name: "ok", description: "d".repeat(MAX_DESCRIPTION_LENGTH + 1) }, { name: null, description: "descriptionTooLong", classes: null }],
    [{ name: "ok", classes: [row("a"), row("a", "b")] }, { name: null, description: null, classes: "classTwice" }],
  ])("checks %j", (change, expected) => {
    expect(checkDraft({ ...emptyDraft(), ...change })).toEqual(expected);
  });
});
