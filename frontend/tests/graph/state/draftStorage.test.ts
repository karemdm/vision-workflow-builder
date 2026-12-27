import { describe, expect, it } from "vitest";
import {
  DRAFT_FORMAT,
  MAX_DRAFT_CHARS,
  draftFrom,
  readDraft,
  removeDraft,
  sameDocument,
  writeDraft,
  type VersionedDraft,
} from "../../../src/graph/state/draftStorage";
import type { BrowserStorage } from "../../../src/storage/browserStorage";

/** A test document. */
interface Doc {
  name: string;
  nodes: { id: string; ui: Record<string, unknown> }[];
}

/** The shape check of a test document. */
const isDoc = (value: unknown): value is Doc => typeof value === "object" && value !== null && typeof (value as Doc).name === "string" && Array.isArray((value as Doc).nodes);

/** In-memory storage. */
function memory(initial: Record<string, string> = {}): BrowserStorage & { data: Record<string, string> } {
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

/** A storage whose every call throws, like a blocked or full one. */
const BROKEN: BrowserStorage = {
  getItem: () => {
    throw new Error("blocked");
  },
  setItem: () => {
    throw new Error("quota");
  },
  removeItem: () => {
    throw new Error("blocked");
  },
};

/** The draft key of the tests. */
const KEY = "vwb.testDraft.p1";

/** A draft based on version 3. */
const DRAFT: VersionedDraft<Doc> = { base: 3, savedAt: "2026-12-25T10:42:00.000Z", document: { name: "a", nodes: [{ id: "n", ui: {} }] } };

/** The stored text of a record. */
const stored = (record: unknown): Record<string, string> => ({ [KEY]: JSON.stringify(record) });

describe("draftStorage", () => {
  it("reads back what it wrote, with or without a base version, under its key only", () => {
    const storage = memory();
    expect(readDraft(storage, KEY, isDoc)).toBeNull();
    expect(writeDraft(storage, KEY, DRAFT)).toBe(true);
    expect(readDraft(storage, KEY, isDoc)).toEqual(DRAFT);
    writeDraft(storage, KEY, { ...DRAFT, base: null });
    expect(readDraft(storage, KEY, isDoc)?.base).toBeNull();
    expect(readDraft(storage, "vwb.testDraft.p2", isDoc)).toBeNull();
    removeDraft(storage, KEY);
    expect(storage.data).toEqual({});
  });

  it.each([
    ["text that is not JSON", null],
    ["another format", { ...DRAFT, format: DRAFT_FORMAT + 1 }],
    ["a base that is not a version number", { ...DRAFT, format: DRAFT_FORMAT, base: 0 }],
    ["a time that is not a date", { ...DRAFT, format: DRAFT_FORMAT, savedAt: "soon" }],
    ["a document the check refuses", { ...DRAFT, format: DRAFT_FORMAT, document: { nodes: [] } }],
  ])("drops and removes a stored draft with %s", (_case, record) => {
    const storage = memory(record === null ? { [KEY]: "{not json" } : stored(record));
    expect(readDraft(storage, KEY, isDoc)).toBeNull();
    expect(storage.data).toEqual({});
  });

  it("rebuilds only a record of the current format", () => {
    expect(draftFrom({ format: DRAFT_FORMAT, ...DRAFT }, isDoc)).toEqual(DRAFT);
    expect(draftFrom([DRAFT], isDoc)).toBeNull();
  });

  it("drops a stored draft that is too long, and does not write one", () => {
    const huge = { ...DRAFT, document: { name: "a", nodes: [{ id: "n", ui: { label: "x".repeat(MAX_DRAFT_CHARS) } }] } };
    const storage = memory(stored({ format: DRAFT_FORMAT, ...huge }));
    expect(readDraft(storage, KEY, isDoc)).toBeNull();
    expect(storage.data).toEqual({});
    expect(writeDraft(storage, KEY, huge)).toBe(false);
    expect(storage.data).toEqual({});
  });

  it("survives a blocked or full storage", () => {
    expect(readDraft(BROKEN, KEY, isDoc)).toBeNull();
    expect(writeDraft(BROKEN, KEY, DRAFT)).toBe(false);
    expect(() => removeDraft(BROKEN, KEY)).not.toThrow();
  });

  it("compares documents by content, whatever the order of their keys, ignoring undefined values", () => {
    expect(sameDocument({ a: 1, b: [{ c: 2, d: undefined }] }, { b: [{ c: 2 }], a: 1 })).toBe(true);
    expect(sameDocument({ a: 1 }, { a: 2 })).toBe(false);
  });
});
